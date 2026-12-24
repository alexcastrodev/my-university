---
version: 1.1
updatedAt: 2026-12-24
title: "Semântica REST: Status Codes e Idempotência"
summary: "Um PUT sem o preço zerou o preço, e um POST repetido criou dois jogos. Qual verbo e qual código de resposta usar em cada operação, e o que pode ser repetido sem medo."
---
## Objective

A internet falha, e o cliente manda a mesma requisição de novo. O que acontece? Mandei cada uma duas vezes:

| Requisição | 1ª | 2ª | Resultado |
|---|---|---|---|
| `DELETE /games/2` | 204 | 204 | Apagado, como deveria |
| `POST /games` | 201 | 201 | **Dois jogos iguais** |

O verbo é uma promessa. Navegadores, proxies e bibliotecas repetem um `GET` ou um `DELETE` sem perguntar, porque confiam nela.

Esta lição mostra qual verbo e qual código usar em cada caso.

## Use Cases

- Criar as rotas para ler, criar, mudar e apagar algo.
- Deixar o cliente tentar de novo sem medo.
- Dizer com clareza se o cliente errou, ou se a coisa não existe.

## Deep Dive

Rodei os exemplos no .NET 10.0.16 e no 11.0.1.

### Os verbos

| Verbo | Para | Pode repetir? |
|---|---|---|
| `GET` | Ler. Nunca muda nada | Sim |
| `PUT` | Substituir tudo | Sim |
| `DELETE` | Apagar | Sim |
| `POST` | Criar | **Não** |

Poder repetir sem mudar o resultado se chama ser **idempotente**.

Para um `POST` em que repetir é grave, como um pagamento, o cliente manda uma chave única junto, e o servidor reconhece a repetição.

### As respostas

| Situação | Código |
|---|---|
| Leu. Uma lista vazia também conta | 200 |
| Criou | 201, com o endereço em `Location` |
| Mudou ou apagou, nada a mostrar | 204 |
| Os dados enviados estão errados | 400 |
| Não existe | 404 |
| Conflita com o que já existe, como um nome repetido | 409 |

### O que não existe é um 404

O código mais curto responde errado:

```csharp
app.MapGet("/games/{id}", async (int id, StoreDb db) => await db.Games.FindAsync(id));
```

Para um jogo que não existe, deu **`200`** com o texto `null`. O cliente acha que funcionou. O certo:

```csharp
app.MapGet("/games/{id}", async (int id, StoreDb db) =>
    await db.Games.FindAsync(id) is { } game
        ? Results.Ok(game.ToDetails())
        : Results.NotFound());
```

### O `PUT` substitui tudo

Mandei só o nome:

```text
PUT /games/2   {"name":"Mario"}      204
GET /games/2   {"id":2,"name":"Mario","genreId":1,"price":0.0}
```

O preço virou **zero**. Em um `PUT`, o cliente precisa mandar todos os campos. Para mudar só um, crie uma rota específica, como `PUT /games/2/price`, ou use `PATCH`.

### Apagando

```csharp
app.MapDelete("/games/{id}", async (int id, StoreDb db) =>
{
    await db.Games.Where(g => g.Id == id).ExecuteDeleteAsync();
    return Results.NoContent();
});
```

Apagar o que já não existe também dá 204: o cliente queria que não existisse, e não existe. Há quem prefira 404 na segunda vez. Escolha um e use na API inteira.

### Erros em um formato só

Por padrão, o 404 vem com o corpo vazio. Três linhas dão um formato padrão a todos os erros:

```csharp
builder.Services.AddProblemDetails();
// depois do Build:
app.UseExceptionHandler();
app.UseStatusCodePages();
```

```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.5",
 "title":"Not Found","status":404,"traceId":"00-9be57bb6..."}
```

Com só a primeira linha, o 404 continua vazio.

## Trade-offs

- **`204` ao apagar duas vezes** é simples, mas o cliente não sabe se foi ele quem apagou.
- **O `ExecuteDeleteAsync` vai direto ao banco**: é rápido, e pula as regras que você pôs no `SaveChanges`.
- **Nada obriga o código certo**: uma rota pode responder 200 com um erro dentro. Teste os códigos, e não só o conteúdo.

## Lab

Neste lab você recebe uma API CRUD de jogos em memória que compila, mas em que todo handler responde `200 OK`, até para um jogo que não existe. O seu trabalho é corrigir cada endpoint para que um cliente HTTP genérico, um proxy que refaz tentativas e um front end possam confiar na resposta. A ideia central é sentir os status codes que os clientes REST esperam: `404` para recurso ausente, `201` com `Location` na criação, `204` em update e delete, e um `DELETE` idempotente.

**O cenário**

Os testes descrevem o contrato, então vale ler os nomes deles primeiro. Eles usam `WebApplicationFactory<Program>` e criam jogos pela própria API.

- `GameStore.cs`: o store em memória (`All`, `Find`, `Add`, `Replace` que devolve `false` se o id não existe, e `Remove`) e os records `Game`, `CreateGameDto` e `UpdateGameDto`.
- `GamesEndpoints.cs`: o grupo `/games` com GET lista, GET por id, POST, PUT e DELETE, todos devolvendo 200 hoje, e a constante `GetGameEndpointName`.
- `Program.cs`: registra o store e chama `MapGamesEndpoints`.

**O que você vai fazer, passo a passo**

1. **Responder 404 para o que não existe (TODO-00).** Em `GET /games/{id}`, devolva `404 Not Found` quando o jogo não existe, e `200` com o jogo quando existe.
2. **Criar com 201 e Location (TODO-01).** Dê ao GET por id o nome de rota `GetGameEndpointName` e faça o `POST /games` responder `201 Created` com `CreatedAtRoute`, apontando o header `Location` para o novo jogo e devolvendo-o no corpo. O cliente deve conseguir seguir o `Location`. Repare que enviar o mesmo POST duas vezes cria dois jogos: o POST não é idempotente.
3. **Atualizar com 404 ou 204 (TODO-02).** Em `PUT /games/{id}`, devolva `404` para um id desconhecido e `204 No Content` depois de substituir o jogo. Repare que o mesmo PUT repetido deixa o mesmo estado: o PUT é idempotente.
4. **Apagar sempre com 204 (TODO-03).** Em `DELETE /games/{id}`, devolva `204 No Content` toda vez, inclusive quando o jogo já tinha sumido. É isso que torna o delete seguro de repetir.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar a diferença de idempotência entre POST, PUT e DELETE, e por que um proxy pode repetir um PUT ou um DELETE mas não um POST sem risco.

**Desafios opcionais**

- **TODO-04:** faça o handler do GET por id devolver `Results<Ok<Game>, NotFound>` com `TypedResults`, para que as respostas possíveis apareçam na assinatura.
- **TODO-05:** registre `AddProblemDetails()`.
- **TODO-06:** adicione `UseExceptionHandler()` e `UseStatusCodePages()`, chame `GET /games/9999` e compare o corpo com e sem os TODO-05 e TODO-06.

**Pré-requisitos:** Minimal APIs e route groups básicos, verbos HTTP e famílias de status code, e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. O app compila no estado inicial, e os testes de status falham porque tudo responde 200, até você corrigir cada handler seguindo os comentários TODO em `GamesEndpoints.cs`.

## Documentation Links

- [Create responses in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/responses) (doc)
- [TypedResults vs Results, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/responses#typedresults-vs-results) (doc)
- [Handle errors in ASP.NET Core APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/error-handling-api) (doc)
- [HTTP semantics, RFC 9110](https://www.rfc-editor.org/rfc/rfc9110) (doc)
- [Problem Details for HTTP APIs, RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) (doc)
- [ExecuteUpdate and ExecuteDelete, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete) (doc)
