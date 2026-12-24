---
version: 1.1
updatedAt: 2026-12-24
title: "Validação de Entrada em Minimal APIs"
summary: "A validação estava ligada, a regra estava escrita, e um nome vazio passou. Como recusar dados ruins em uma minimal API, e a palavra que faltava na classe."
---
## Objective

Mandei um nome vazio e um preço de 500 para uma API que proíbe os dois. A única diferença é uma palavra:

| Classe | .NET 10 | .NET 11 |
|---|---|---|
| `public record CreateGame(...)` | 400, recusado | 400, recusado |
| `record CreateGame(...)` | **200, aceito** | 400, recusado |

Sem o `public`, o .NET 10 pulou a validação, sem aviso e sem erro.

Esta lição mostra como ligar a validação, o que ela cobre, e como ter certeza de que está funcionando.

## Use Cases

- Recusar um nome vazio, um preço negativo ou um texto gigante.
- Dizer ao front-end quais campos estão errados.
- Não repetir `if` em cada rota.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### Dois passos

Escreva as regras na classe:

```csharp
using System.ComponentModel.DataAnnotations;

public record CreateGame(
    [Required][StringLength(50)] string Name,
    int GenreId,
    [Range(1, 100)] decimal Price);
```

E ligue. **Sem esta linha, as regras não fazem nada**:

```csharp
builder.Services.AddValidation();
```

Agora, o seu método só é chamado se tudo está certo. Se não, o cliente recebe todos os erros de uma vez:

```json
{"title":"One or more validation errors occurred.",
 "errors":{
   "Name":["The Name field is required."],
   "Price":["The field Price must be between 1 and 100."]}}
```

Também funciona nos parâmetros da URL: `([Range(1, 100)] int page)` recusou `?page=0`.

### Garanta com um teste

Como a falha é silenciosa, faça um teste para cada classe que vem de fora:

```csharp
var answer = await client.PostAsJsonAsync("/games", new { name = "", price = 500 });

Assert.Equal(HttpStatusCode.BadRequest, answer.StatusCode);
```

### O que os atributos não veem

Eles olham um valor de cada vez, e não conhecem o banco. Mandei um gênero que não existe:

```text
POST /games  {"name":"X","genreId":17,"price":5}
500
```

O cliente errou, mas a resposta diz que foi o servidor. Você precisa conferir:

```csharp
if (!await db.Genres.AnyAsync(g => g.Id == data.GenreId))
    return Results.ValidationProblem(new Dictionary<string, string[]>
    {
        ["GenreId"] = ["This genre does not exist."]
    });
```

| Regra | Onde pôr |
|---|---|
| Tamanho, faixa, obrigatório | Atributo |
| Um campo depende de outro | `IValidatableObject` na classe |
| Existe no banco | Na rota |
| Não pode repetir | Um índice único no banco, respondendo 409 |

### Uma regra sua

```csharp
public sealed class NotInFutureAttribute : ValidationAttribute
{
    protected override ValidationResult? IsValid(object? value, ValidationContext context) =>
        value is DateOnly date && date > DateOnly.FromDateTime(DateTime.UtcNow)
            ? new ValidationResult("The date cannot be in the future.")
            : ValidationResult.Success;
}
```

## Trade-offs

- **Dado válido não é dado permitido**: a validação não diz se aquele usuário pode fazer aquilo.
- **Mantenha o mesmo limite no banco**: 50 no atributo e 50 na coluna. Use uma constante para os dois.
- **Sem o `AddValidation`, o nome vazio dá 500**, quando o banco o recusa. É melhor recusar na entrada.
- **Para muitas regras que dependem de outras**, uma biblioteca como o FluentValidation é mais clara. É mais uma dependência.

## Lab

Neste lab você recebe uma API de jogos que aceita qualquer coisa: o `POST /games` armazena o DTO sem nenhuma checagem, então um jogo sem nome ou com preço 500 é criado sem reclamar, e `GET /games?page=` aceita qualquer página. O seu trabalho é declarar as regras, ligar a validação embutida do ASP.NET Core e descobrir uma armadilha que faz as regras não terem efeito nenhum. A ideia central é que requisições inválidas sejam rejeitadas com `400 Bad Request` antes de o handler rodar.

**O cenário**

Os testes sobem a API em memória com `WebApplicationFactory<Program>` e conferem o status, as chaves dentro de `errors` e que um jogo inválido não é armazenado.

- `Program.cs`: registra o `GameStore` e chama `MapGamesEndpoints`.
- `GamesEndpoints.cs`: o grupo `/games` com `GET /` (parâmetro `page`, padrão 1) e `POST /`.
- `CreateGameDto.cs`: o record de entrada (`Name`, `GenreId`, `Price`, `ReleaseDate`).
- `GameStore.cs`: o store em memória, com `Add` e `Count`.

**O que você vai fazer, passo a passo**

1. **Ligar a validação (TODO-00).** Em `Program.cs`, registre os serviços de validação do ASP.NET Core, para que as data annotations sejam checadas antes do handler.
2. **Declarar as regras (TODO-01).** Em `CreateGameDto`, anote os parâmetros posicionais: `Name` obrigatório com no máximo 50 caracteres, `GenreId` de 1 a 50 e `Price` de 1 a 100.
3. **Descobrir a armadilha (TODO-02).** Rode os testes depois dos dois primeiros passos: alguns testes de POST deveriam passar e não passam. Descubra por que esse tipo nunca é validado (olhe com atenção a declaração dele) e corrija. Esse é o ponto do lab: as anotações podem estar certas e mesmo assim não fazer nada, sem erro nenhum.
4. **Validar um parâmetro simples (TODO-03).** Em `GamesEndpoints`, rejeite valores de `page` fora de 1 a 100 anotando o parâmetro.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar por que o handler nem chega a rodar com um body inválido, por que todos os campos inválidos aparecem na mesma resposta e o que estava impedindo as anotações de valer no TODO-02.

**Desafios opcionais**

- **TODO-04:** crie um `NotFutureAttribute` (um `ValidationAttribute` customizado) e aplique em `ReleaseDate` para rejeitar datas de lançamento no futuro.
- **TODO-05:** envie um body inválido com `curl` e leia a resposta com atenção. Note a capitalização das chaves em `errors`.

**Pré-requisitos:** Minimal APIs básicos (`MapGet`, `MapPost`, route groups), records e atributos em C# e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. O app compila no estado inicial, e os testes de validação falham até você completar os TODOs marcados em comentário em `Program.cs`, `CreateGameDto.cs` e `GamesEndpoints.cs`.

## Documentation Links

- [Validation in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding#validation-support-in-minimal-apis) (doc)
- [What's new in ASP.NET Core 10, validation support](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0#validation-support-in-minimal-apis) (doc)
- [System.ComponentModel.DataAnnotations namespace, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.componentmodel.dataannotations) (doc)
- [Handle errors in ASP.NET Core APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/error-handling-api) (doc)
- [FluentValidation documentation](https://docs.fluentvalidation.net/) (doc)
