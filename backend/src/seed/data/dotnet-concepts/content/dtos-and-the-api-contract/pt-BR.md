---
version: 1.1
updatedAt: 2026-12-24
title: "DTOs e o Contrato da API"
summary: "Um cliente mandou um campo a mais no JSON, e aprovou o próprio jogo. Por que uma API não deve receber nem devolver as classes do banco, e o que usar no lugar delas."
---
## Objective

Uma loja deixa qualquer pessoa enviar um jogo, e alguém da equipe aprova. Fiz a rota do jeito mais curto, recebendo a classe do banco:

```csharp
app.MapPost("/games", async (Game game, StoreDb db) =>
{
    db.Games.Add(game);
    await db.SaveChangesAsync();
    return game;
});
```

Depois mandei dois campos que o formulário não tem:

```text
POST  {"name":"Hack","genreId":1,"approved":true,"id":777}
200   {"id":777,"name":"Hack","approved":true}
```

Aprovei o meu próprio jogo, e escolhi o `id`. A classe do banco aceita tudo o que ela tem.

A solução é um **DTO**: uma classe pequena que tem só o que entra ou sai pela API.

## Use Cases

- Impedir que o cliente mude campos que não são dele.
- Mudar o banco sem quebrar quem usa a API.
- Não vazar dados internos, como o hash de uma senha.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com EF Core e SQLite.

### Uma classe para cada uso

Um `record` é ideal, porque é uma linha:

```csharp
public record CreateGame(string Name, int GenreId, decimal Price);          // o que entra
public record GameDetails(int Id, string Name, int GenreId, decimal Price); // um jogo
public record GameSummary(int Id, string Name, string Genre);               // cada linha da lista
```

O `CreateGame` não tem `Approved` nem `Id`. Se alguém mandar, eles são ignorados.

E repare no gênero: na lista ele é um texto, para mostrar na tela. Nos detalhes é um número, para preencher o formulário. São necessidades diferentes, então são classes diferentes.

### Devolver a classe do banco também falha

```csharp
app.MapGet("/games", async (StoreDb db) => await db.Games.Include(g => g.Genre).ToListAsync());
```

Respondeu **500**. O jogo tem um gênero, que tem uma lista de jogos, que têm um gênero... O JSON nunca acabaria.

### Em uma lista, deixe o banco escolher as colunas

```csharp
app.MapGet("/games", async (StoreDb db) =>
    await db.Games
        .Select(g => new GameSummary(g.Id, g.Name, g.Genre!.Name))
        .ToListAsync());
```

```sql
SELECT "g"."Id", "g"."Name", "g0"."Name"
FROM "Games" AS "g"
INNER JOIN "Genres" AS "g0" ON "g"."GenreId" = "g0"."Id"
```

Trouxe só as três colunas, e você não precisa do `Include`.

### Onde converter?

Em métodos ao lado dos DTOs, para não repetir em cada rota:

```csharp
public static class GameMapping
{
    public static Game ToEntity(this CreateGame d) =>
        new() { Name = d.Name, GenreId = d.GenreId, Price = d.Price };

    public static GameDetails ToDetails(this Game g) =>
        new(g.Id, g.Name, g.GenreId, g.Price);
}
```

A rota fica fácil de ler:

```csharp
var game = data.ToEntity();
db.Games.Add(game);
await db.SaveChangesAsync();        // o banco preenche o Id
return Results.CreatedAtRoute("GetGame", new { id = game.Id }, game.ToDetails());
```

## Trade-offs

- **São mais classes e mais código.** Em um teste que você vai jogar fora, não vale a pena. Em uma API que outros usam, vale.
- **Esquecer um campo não dá erro**: você cria `Description`, esquece no `ToEntity`, e ele nunca é salvo. Faça um teste que salva e lê com todos os campos preenchidos.
- **Não faça um DTO igual à tabela.** Olhe para a tela ou para quem vai usar, e ponha só o necessário.
- **Bibliotecas que convertem sozinhas** ajudam quando há muitas classes. Prefira as que geram código ao compilar, como o Mapperly: os erros aparecem antes de rodar.

## Lab

Neste lab você recebe uma entidade `Game` de persistência, quatro DTOs já declarados e uma classe de mapeamento cujos métodos ainda lançam `NotImplementedException`. O seu trabalho é implementar todo o mapeamento num só lugar. A ideia central é manter o contrato da API separado do modelo de persistência: um DTO por caso de uso, mapeado de e para a entidade em um único ponto, com uma projeção de query reutilizável, para que os handlers leiam como intenção, por exemplo `db.Games.Add(dto.ToEntity())`.

**O cenário**

`Game` tem `GenreId`, a navegação `Genre` e um `Id` gerado pelo banco. A API expõe quatro formas dele.

- `Models.cs`: as entidades `Game` e `Genre`.
- `Dtos.cs`: `CreateGameDto` e `UpdateGameDto` (entrada), `GameDetailsDto` (com o `GenreId` numérico) e `GameSummaryDto` (com o nome do gênero), todos records.
- `GameMappingExtensions.cs`: o mapeamento inteiro, com `ToEntity`, `ApplyTo`, `ToDetailsDto`, `ToSummaryDto` e `SummaryProjection`.

Os testes não usam banco nem HTTP: são testes de unidade do mapeamento, e um deles serializa o resumo para garantir que o JSON do contrato não muda.

**O que você vai fazer, passo a passo**

1. **Criar a entidade a partir do DTO (TODO-00).** Em `ToEntity`, monte um `Game` com os campos do `CreateGameDto` e não defina o `Id`, porque o banco é o dono dele.
2. **Aplicar uma atualização (TODO-01).** Em `ApplyTo`, copie todos os campos do `UpdateGameDto` para o `Game` existente, exceto o `Id`.
3. **Mapear para detalhes (TODO-02).** Em `ToDetailsDto`, devolva a forma de detalhes, em que o gênero é o `GenreId` numérico.
4. **Mapear para resumo com mensagem clara (TODO-03).** Em `ToSummaryDto`, use o nome do gênero. Se a navegação `Genre` não foi carregada, lance `InvalidOperationException` com mensagem que cite `Genre`, em vez de deixar escapar uma `NullReferenceException`.
5. **Escrever a projeção como Expression (TODO-04).** Troque o corpo de `SummaryProjection` por uma expressão que constrói um `GameSummaryDto` a partir de um `Game` (usando `g.Genre!.Name`). Ela é uma `Expression`, e não um método, para que um provider de query como o EF Core consiga traduzi-la em SQL e selecionar só essas colunas.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar por que `ToDetailsDto` e `ToSummaryDto` existem como duas formas, por que `SummaryProjection` precisa ser uma `Expression` e não um `Func`, e o que acontece com o contrato quando um campo novo é esquecido no mapeamento.

**Desafios opcionais**

- **TODO-05:** faça `ToSummaryDto` reaproveitar `SummaryProjection` (compilando uma vez) para que os dois mapeamentos não divirjam. O que se perde e o que se ganha?
- **TODO-06:** adicione `Description` em `Game` e em `CreateGameDto`, mas esqueça em `ToEntity`. Que teste você escreveria para pegar isso?

**Pré-requisitos:** records e métodos de extensão em C#, LINQ e `IQueryable`, e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. No estado inicial os testes falham com `NotImplementedException`, e cada método de `GameMappingExtensions.cs` traz o TODO correspondente em comentário.

## Documentation Links

- [Records, C# reference, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/builtin-types/record) (doc)
- [Create responses in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/responses) (doc)
- [How to serialize and deserialize JSON, System.Text.Json, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/how-to) (doc)
- [Efficient querying, projections, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/efficient-querying) (doc)
- [Mapperly, source-generated object mapper](https://mapperly.riok.app/) (doc)
