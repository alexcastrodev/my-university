---
version: 1.2
updatedAt: 2026-12-24
title: "Route Constraints, Short-Circuit e Resultados de Handlers"
summary: "O mesmo endereço errado dá 404 em uma rota e 400 na outra. Como restringir o que uma rota aceita, responder sem passar pelo resto, e no que cada retorno se transforma."
---
## Objective

Duas rotas que esperam um número, chamadas com `abc`:

```csharp
app.MapGet("/a/{id:int}", (int id) => id);     // GET /a/abc -> 404
app.MapGet("/b/{id}", (int id) => id);         // GET /b/abc -> 400
```

Na primeira, a rota diz "só aceito números". `abc` não é um, então essa rota **não existe** para ele. Na segunda, a rota existe, e o valor está errado.

Para o cliente, o 400 é mais útil: diz que ele errou. Esta lição mostra quando usar o `:int`, e outros detalhes entre a URL e a resposta.

## Use Cases

- Ter `/games/12` e `/games/zelda` em rotas diferentes.
- Responder a um health check sem encher o log.
- Saber por que uma rota respondeu texto, e não JSON.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### Quando usar uma restrição

Para **escolher** entre rotas parecidas:

```csharp
app.MapGet("/games/{id:int}", (int id) => "by id");
app.MapGet("/games/{slug}", (string slug) => "by name");
```

```text
GET /games/12       by id
GET /games/zelda    by name
```

E não para validar dados. Para isso, use a [validação](input-validation-in-minimal-apis), que explica o erro.

| Restrição | Aceita |
|---|---|
| `int`, `guid`, `bool`, `datetime` | Aquele tipo |
| `alpha` | Só letras de A a Z |
| `length(3)`, `min(1)`, `range(1,5)` | Aquele tamanho ou valor |
| `regex(^\\d{{3}}$)` | O que combina |

Na `regex`, escreva as chaves dobradas. É difícil de ler: use raramente.

### Respondendo sem passar pelo resto

Um health check é chamado a cada poucos segundos, e não precisa de log nem de login:

```csharp
app.MapGet("/health", () => "ok").ShortCircuit();
app.MapShortCircuit(404, "favicon.ico", "robots.txt");
```

Pus um contador em um [middleware](middleware-pipeline-and-program-cs). Ele contou **zero** nessas requisições: elas foram respondidas antes.

Não use isso em uma rota que precisa de login: não há login no atalho. Se você acrescentar `RequireAuthorization()`, dá 500.

### No que cada retorno se transforma?

| Retorno | Resposta |
|---|---|
| `"42"` | Texto: `42` |
| `42` | **JSON**: `42` |
| Um objeto | JSON |
| Um objeto nulo | 200, com o texto `null` |
| Uma `string` nula | **500** |

O nulo é a armadilha mais comum. Se algo pode não existir, diga:

```csharp
app.MapGet("/games/{id}", async (int id, StoreDb db) =>
    await db.Games.FindAsync(id) is { } game ? Results.Ok(game) : Results.NotFound());
```

### Dizendo quais são as respostas possíveis

`Results` pode ser qualquer coisa, e a documentação da API não sabe o que mostrar. `TypedResults` diz:

```csharp
app.MapGet("/games/{id}", async Task<Results<Ok<Game>, NotFound>> (int id, StoreDb db) =>
    await db.Games.FindAsync(id) is { } game ? TypedResults.Ok(game) : TypedResults.NotFound());
```

Agora, devolver algo que não está na lista não compila, e o OpenAPI mostra o 200 e o 404 sozinho.

## Trade-offs

- **Uma restrição esconde o motivo do erro**: o cliente recebe um 404 e acha que o endereço está errado.
- **O `ShortCircuit` também pula os cabeçalhos de segurança e o CORS.** Use só no que é público e simples.
- **`Results<...>` deixa a linha longa.** Vale a pena em APIs públicas, onde a documentação importa.

## Documentation Links

- [Routing in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/routing) (doc)
- [Create responses in Minimal API applications, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/responses) (doc)
- [Parameter binding in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding) (doc)
- [Route handler delegates in Minimal APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/route-handlers) (doc)
- [Handle errors in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/handle-errors) (doc)
