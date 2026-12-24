---
version: 1.1
updatedAt: 2026-12-24
title: "Minimal APIs: Roteamento e Route Groups"
summary: "Uma rota errada, e todas as outras passaram a responder 500. Como uma URL chega ao seu método no ASP.NET Core, de onde vem cada parâmetro, e como organizar as rotas."
---
## Objective

Em uma **minimal API**, você liga uma URL a um método, e pronto:

```csharp
var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

app.MapGet("/games/{id}", (int id) => $"Game {id}");

app.Run();
```

Ninguém disse de onde vem o `id`: o ASP.NET Core descobriu sozinho. Quando ele descobre errado, é estranho. Acrescentei **uma** rota com um erro a uma aplicação que funcionava:

| Requisição | Antes | Depois |
|---|---|---|
| A rota nova | - | 500 |
| As outras rotas, em que não mexi | 200 | **500** |

Esta lição mostra as regras que ele usa, e como organizar muitas rotas.

## Use Cases

- Criar uma API pequena com pouco código.
- Dividir um `Program.cs` que cresceu demais.
- Exigir login em todas as rotas de um recurso, em um lugar só.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com os mesmos resultados.

### De onde vem cada parâmetro?

```csharp
app.MapGet("/games/{id}", (int id) => ...);        // do caminho
app.MapGet("/games", (string? genre) => ...);      // de ?genre=rpg
app.MapPost("/games", (CreateGame data) => ...);   // do JSON do corpo
app.MapGet("/count", (StoreDb db) => ...);         // dos serviços registrados
```

Ele procura nesta ordem: o nome está no caminho? É um tipo simples, como um número ou um texto? É um serviço registrado? Se não é nada disso, só pode ser o **corpo**.

### O erro que quebrou tudo

Um `GET` não tem corpo. Então, isto é um erro:

```csharp
app.MapGet("/search", (Filter filter) => ...);     // Filter é uma classe
app.MapGet("/report", (IReports reports) => ...);  // esqueci de registrar IReports
```

```text
InvalidOperationException: Body was inferred but the method does not allow inferred body parameters.
```

Repare na segunda linha: o erro fala de **corpo** (body), mas o problema é um serviço que não foi registrado. E como as rotas são montadas juntas, na primeira requisição, **todas** falham.

Para a primeira linha, use `[AsParameters]`, que lê cada propriedade da URL.

### O que ele responde quando o valor está errado?

| Requisição | Rota | Resposta |
|---|---|---|
| `/a/abc` | `/a/{id}`, com `int id` | 400 |
| `/b/abc` | `/b/{id:int}` | **404** |
| `/p` | `(int page)` | 400 |
| `/p` | `(int page = 1)` | 200, com 1 |

E a ordem em que você escreve as rotas não importa: com `/s/{id}` registrada **antes** de `/s/search`, a requisição `/s/search` foi para a certa. A mais específica ganha.

### Organizando: um grupo para cada recurso

```csharp
public static class GamesEndpoints
{
    public static void MapGames(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/games").WithTags("Games");

        group.MapGet("/{id}", GetGame).WithName("GetGame");
        group.MapPost("/", CreateGame);
        group.MapDelete("/{id}", DeleteGame);
    }

    static async Task<IResult> GetGame(int id, StoreDb db) { /* ... */ }
}
```

No `Program.cs`, sobra uma linha: `app.MapGames();`.

O `/games` é escrito uma vez só. E o que você acrescenta ao grupo vale para todas as rotas dele, como `group.RequireAuthorization()`.

### Dando nome a uma rota

Depois de criar um jogo, é bom dizer onde ele está. Com o nome, você não escreve a URL à mão:

```csharp
return Results.CreatedAtRoute("GetGame", new { id = game.Id }, details);
```

```text
201 Created
Location: http://localhost:5005/games/1
```

Ponha o nome em uma constante. Digitei errado, e compilou: só deu 500 ao rodar.

## Trade-offs

- **Menos código que controllers, e menos regras**: ninguém obriga você a organizar. Use um arquivo para cada recurso desde o começo.
- **Se a função passar de umas 5 linhas**, tire-a para um método. É mais fácil de ler e de testar.
- **Teste pelo menos uma requisição em cada build**: bastaria para pegar o erro que quebra tudo.

## Lab

Neste lab você recebe uma API de jogos que sobe, mas não mapeia nenhum endpoint: `MapGamesEndpoints` existe e está vazio, e o `Program` o chama direto na raiz. O seu trabalho é construir os endpoints um por vez, cada um exercitando uma fonte de binding diferente, e agrupá-los numa route group. A ideia central é sentir como o Minimal API decide de onde vem cada parâmetro (rota, query, body, serviço), como um nome de rota permite que um `201` aponte para o recurso criado, e como um grupo compartilha prefixo e metadados.

**O cenário**

Uma loja de jogos com um `GameStore` em memória que já começa com três jogos. Os testes sobem a API em memória com `WebApplicationFactory<Program>` e verificam o espaço de URLs, os valores ligados e os metadados que o grupo anexa.

- `Program.cs`: registra o `GameStore` como singleton e chama `app.MapGamesEndpoints()`.
- `GamesEndpoints.cs`: a extensão de `IEndpointRouteBuilder` onde ficam os endpoints, cada TODO com a regra em comentário.
- `GameStore.cs`: `Game`, `CreateGameRequest` e o store, com `Add`, `Search` e `Count`.

**O que você vai fazer, passo a passo**

1. **Prefixar tudo com `/api` (TODO-00).** Em `Program.cs`, mapeie os endpoints de jogos dentro de uma route group `/api`, sem mexer nos caminhos dentro de `GamesEndpoints`. Depois disso `/games` na raiz deve dar 404.
2. **Criar o grupo `/games` (TODO-01).** Em `GamesEndpoints`, crie um grupo para `/games` com a tag `Games`. Todos os endpoints abaixo são mapeados nele, com caminhos relativos.
3. **Ligar a query string (TODO-02).** `GET /` recebe `genre` (opcional) e `page` (padrão 1) e devolve `Results.Ok(new { genre, page })`.
4. **Ligar o id da rota (TODO-03).** `GET /{id}` com restrição de inteiro, para que `/games/abc` seja 404 e não 400. Devolva `Results.Ok(new { kind = "byId", id })` e dê à rota o nome `GetGameEndpointName`.
5. **Fazer o literal vencer o parâmetro (TODO-04).** `GET /search` liga `q` da query e usa `GameStore.Search`, devolvendo `Results.Ok(new { kind = "search", results })`. Garanta que `/{id}` não o engula.
6. **Injetar um serviço (TODO-05).** `GET /count` recebe o `GameStore` do container e devolve `Results.Ok(new { total = store.Count })`.
7. **Criar com Location (TODO-06).** `POST /` recebe um `CreateGameRequest` do body, adiciona ao store e responde 201 com um header `Location` que aponta para a rota nomeada.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar de onde vem cada parâmetro de cada handler, por que `/api/games/abc` dá 404 e por que o `Location` do `201` é montado a partir do nome da rota e não de uma string escrita à mão.

**Desafios opcionais**

- **TODO-07:** tire a restrição `:int` de `/{id}` e peça `/api/games/abc`. Que status você recebe e por que é diferente de 404?
- **TODO-08:** troque o handler de `count` por um `GET` com parâmetro de tipo complexo e chame. Leia a exceção e explique por que o app subiu normalmente.

**Pré-requisitos:** lambdas e métodos de extensão em C#, verbos e status codes HTTP e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. O app compila no estado inicial, e os testes falham até você mapear cada endpoint seguindo os comentários TODO.

## Documentation Links

- [Minimal APIs overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/overview) (doc)
- [Route handlers in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/route-handlers) (doc)
- [Parameter binding in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding) (doc)
- [Routing in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/routing) (doc)
- [Filters in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/min-api-filters) (doc)
