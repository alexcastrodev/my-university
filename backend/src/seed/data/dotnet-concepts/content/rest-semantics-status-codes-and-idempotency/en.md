---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The Internet fails, and the client sends the same request again. What happens? I sent each one twice:

| Request | 1st | 2nd | Result |
|---|---|---|---|
| `DELETE /games/2` | 204 | 204 | Deleted, as it should be |
| `POST /games` | 201 | 201 | **Two equal games** |

The verb is a promise. Browsers, proxies and libraries repeat a `GET` or a `DELETE` without asking, because they trust in it.

This lesson shows which verb and which code to use in each case.

## Use Cases

- Creating the routes to read, create, change and delete something.
- Letting the client try again without fear.
- Saying clearly whether the client made a mistake, or whether the thing does not exist.

## Deep Dive

I ran the examples on .NET 10.0.16 and 11.0.1.

### The verbs

| Verb | For | Can repeat? |
|---|---|---|
| `GET` | Reading. Never changes anything | Yes |
| `PUT` | Replacing everything | Yes |
| `DELETE` | Deleting | Yes |
| `POST` | Creating | **No** |

Being able to repeat without changing the result is called being **idempotent**.

For a `POST` where repeating is serious, such as a payment, the client sends a unique key together, and the server recognizes the repetition.

### The answers

| Situation | Code |
|---|---|
| Read. An empty list also counts | 200 |
| Created | 201, with the address in `Location` |
| Changed or deleted, nothing to show | 204 |
| The data sent is wrong | 400 |
| Does not exist | 404 |
| Conflicts with what already exists, such as a repeated name | 409 |

### What does not exist is a 404

The shortest code answers wrong:

```csharp
app.MapGet("/games/{id}", async (int id, StoreDb db) => await db.Games.FindAsync(id));
```

For a game that does not exist, it gave **`200`** with the text `null`. The client thinks that it worked. The correct one:

```csharp
app.MapGet("/games/{id}", async (int id, StoreDb db) =>
    await db.Games.FindAsync(id) is { } game
        ? Results.Ok(game.ToDetails())
        : Results.NotFound());
```

### `PUT` replaces everything

I sent only the name:

```text
PUT /games/2   {"name":"Mario"}      204
GET /games/2   {"id":2,"name":"Mario","genreId":1,"price":0.0}
```

The price became **zero**. In a `PUT`, the client needs to send all the fields. To change only one, create a specific route, such as `PUT /games/2/price`, or use `PATCH`.

### Deleting

```csharp
app.MapDelete("/games/{id}", async (int id, StoreDb db) =>
{
    await db.Games.Where(g => g.Id == id).ExecuteDeleteAsync();
    return Results.NoContent();
});
```

Deleting what no longer exists also gives 204: the client wanted it not to exist, and it does not. Some prefer 404 the second time. Choose one and use it in the entire API.

### Errors in only one format

By default, the 404 comes with an empty body. Three lines give a standard format to all the errors:

```csharp
builder.Services.AddProblemDetails();
// after the Build:
app.UseExceptionHandler();
app.UseStatusCodePages();
```

```json
{"type":"https://tools.ietf.org/html/rfc9110#section-15.5.5",
 "title":"Not Found","status":404,"traceId":"00-9be57bb6..."}
```

With only the first line, the 404 continues empty.

## Trade-offs

- **`204` when deleting twice** is simple, but the client does not know whether it was them who deleted it.
- **`ExecuteDeleteAsync` goes straight to the database**: it is fast, and skips the rules that you put in `SaveChanges`.
- **Nothing forces the correct code**: a route can answer 200 with an error inside. Test the codes, and not only the content.

## Lab

In this lab you get an in-memory games CRUD API that compiles, but where every handler answers `200 OK`, even for a game that does not exist. Your job is to fix each endpoint so a generic HTTP client, a retrying proxy and a front end can all trust the response. The core idea is to feel the status codes REST clients expect: `404` for a missing resource, `201` with `Location` on create, `204` on update and delete, and an idempotent `DELETE`.

**The scenario**

The tests describe the contract, so read their names first. They use `WebApplicationFactory<Program>` and create games through the API itself.

- `GameStore.cs`: the in-memory store (`All`, `Find`, `Add`, `Replace` which returns `false` for an unknown id, and `Remove`) and the records `Game`, `CreateGameDto` and `UpdateGameDto`.
- `GamesEndpoints.cs`: the `/games` group with GET list, GET by id, POST, PUT and DELETE, all returning 200 today, and the `GetGameEndpointName` constant.
- `Program.cs`: registers the store and calls `MapGamesEndpoints`.

**What you will do, step by step**

1. **Answer 404 for what does not exist (TODO-00).** In `GET /games/{id}`, return `404 Not Found` when the game does not exist, and `200` with the game when it does.
2. **Create with 201 and Location (TODO-01).** Give the GET by id the route name `GetGameEndpointName` and make `POST /games` answer `201 Created` with `CreatedAtRoute`, pointing the `Location` header at the new game and returning it in the body. The client must be able to follow the `Location`. Notice that sending the same POST twice creates two games: POST is not idempotent.
3. **Update with 404 or 204 (TODO-02).** In `PUT /games/{id}`, return `404` for an unknown id and `204 No Content` after replacing the game. Notice that the same PUT repeated leaves the same state: PUT is idempotent.
4. **Always delete with 204 (TODO-03).** In `DELETE /games/{id}`, return `204 No Content` every time, including when the game was already gone. That is what makes the delete safe to repeat.

**How you know you are done**

`dotnet test` is all green. You should be able to explain the idempotency difference between POST, PUT and DELETE, and why a proxy can retry a PUT or a DELETE but not a POST without risk.

**Optional challenges**

- **TODO-04:** make the GET by id handler return `Results<Ok<Game>, NotFound>` with `TypedResults`, so the possible responses show up in its signature.
- **TODO-05:** register `AddProblemDetails()`.
- **TODO-06:** add `UseExceptionHandler()` and `UseStatusCodePages()`, call `GET /games/9999` and compare the body with and without TODO-05 and TODO-06.

**Prerequisites:** basic Minimal APIs and route groups, HTTP verbs and status code families, and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The app compiles in the starter state, and the status tests fail because everything answers 200, until you fix each handler following the TODO comments in `GamesEndpoints.cs`.

## Documentation Links

- [Create responses in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/responses) (doc)
- [TypedResults vs Results, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/responses#typedresults-vs-results) (doc)
- [Handle errors in ASP.NET Core APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/error-handling-api) (doc)
- [HTTP semantics, RFC 9110](https://www.rfc-editor.org/rfc/rfc9110) (doc)
- [Problem Details for HTTP APIs, RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) (doc)
- [ExecuteUpdate and ExecuteDelete, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete) (doc)
