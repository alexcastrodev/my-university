---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I sent an empty name and a price of 500 to an API that forbids both. The only difference is a word:

| Class | .NET 10 | .NET 11 |
|---|---|---|
| `public record CreateGame(...)` | 400, refused | 400, refused |
| `record CreateGame(...)` | **200, accepted** | 400, refused |

Without `public`, .NET 10 skipped the validation, without a warning and without an error.

This lesson shows how to turn on the validation, what it covers, and how to be sure that it is working.

## Use Cases

- Refusing an empty name, a negative price or a giant text.
- Telling the front end which fields are wrong.
- Not repeating `if` in each route.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### Two steps

Write the rules in the class:

```csharp
using System.ComponentModel.DataAnnotations;

public record CreateGame(
    [Required][StringLength(50)] string Name,
    int GenreId,
    [Range(1, 100)] decimal Price);
```

And turn it on. **Without this line, the rules do nothing**:

```csharp
builder.Services.AddValidation();
```

Now, your method is only called if everything is right. If not, the client receives all the errors at once:

```json
{"title":"One or more validation errors occurred.",
 "errors":{
   "Name":["The Name field is required."],
   "Price":["The field Price must be between 1 and 100."]}}
```

It also works in the parameters of the URL: `([Range(1, 100)] int page)` refused `?page=0`.

### Make sure with a test

As the failure is silent, make one test for each class that comes from outside:

```csharp
var answer = await client.PostAsJsonAsync("/games", new { name = "", price = 500 });

Assert.Equal(HttpStatusCode.BadRequest, answer.StatusCode);
```

### What the attributes do not see

They look at one value at a time, and do not know the database. I sent a genre that does not exist:

```text
POST /games  {"name":"X","genreId":17,"price":5}
500
```

The client made the mistake, but the answer says that it was the server. You need to check:

```csharp
if (!await db.Genres.AnyAsync(g => g.Id == data.GenreId))
    return Results.ValidationProblem(new Dictionary<string, string[]>
    {
        ["GenreId"] = ["This genre does not exist."]
    });
```

| Rule | Where to put it |
|---|---|
| Size, range, required | Attribute |
| One field depends on another | `IValidatableObject` in the class |
| Exists in the database | In the route |
| Cannot repeat | A unique index in the database, answering 409 |

### Your own rule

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

- **Valid data is not permitted data**: the validation does not say whether that user can do that.
- **Keep the same limit in the database**: 50 in the attribute and 50 in the column. Use a constant for both.
- **Without `AddValidation`, the empty name gives 500**, when the database refuses it. It is better to refuse at the entrance.
- **For many rules that depend on others**, a library such as FluentValidation is clearer. It is one more dependency.

## Lab

In this lab you get a games API that accepts anything: `POST /games` stores the DTO with no checks, so a game with no name or a price of 500 is created happily, and `GET /games?page=` accepts any page number. Your job is to declare the rules, turn on ASP.NET Core's built-in validation and discover one trap that makes the rules silently do nothing. The core idea is that invalid requests get rejected with `400 Bad Request` before the handler runs.

**The scenario**

The tests start the API in memory with `WebApplicationFactory<Program>` and check the status, the keys inside `errors` and that an invalid game is not stored.

- `Program.cs`: registers `GameStore` and calls `MapGamesEndpoints`.
- `GamesEndpoints.cs`: the `/games` group with `GET /` (`page` parameter, default 1) and `POST /`.
- `CreateGameDto.cs`: the input record (`Name`, `GenreId`, `Price`, `ReleaseDate`).
- `GameStore.cs`: the in-memory store, with `Add` and `Count`.

**What you will do, step by step**

1. **Turn validation on (TODO-00).** In `Program.cs`, register the ASP.NET Core validation services, so that data annotations are checked before the handler runs.
2. **Declare the rules (TODO-01).** In `CreateGameDto`, annotate the positional parameters: `Name` required with at most 50 characters, `GenreId` from 1 to 50 and `Price` from 1 to 100.
3. **Find the trap (TODO-02).** Run the tests after the first two steps: some POST tests should pass now but do not. Find out why this type is never validated (look closely at its declaration) and fix it. That is the point of the lab: the annotations can be right and still do nothing, with no error at all.
4. **Validate a simple parameter (TODO-03).** In `GamesEndpoints`, reject `page` values outside 1 to 100 by annotating the parameter.

**How you know you are done**

`dotnet test` is all green. You should be able to explain why the handler does not even run with an invalid body, why every invalid field shows up in the same response and what was keeping the annotations from taking effect in TODO-02.

**Optional challenges**

- **TODO-04:** add a `NotFutureAttribute` (a custom `ValidationAttribute`) and apply it to `ReleaseDate` so a release date in the future is rejected.
- **TODO-05:** send an invalid body with `curl` and read the response carefully. Note the casing of the keys under `errors`.

**Prerequisites:** basic Minimal APIs (`MapGet`, `MapPost`, route groups), C# records and attributes, and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The app compiles in the starter state, and the validation tests fail until you complete the TODOs marked in comments in `Program.cs`, `CreateGameDto.cs` and `GamesEndpoints.cs`.

## Documentation Links

- [Validation in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding#validation-support-in-minimal-apis) (doc)
- [What's new in ASP.NET Core 10, validation support](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0#validation-support-in-minimal-apis) (doc)
- [System.ComponentModel.DataAnnotations namespace, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.componentmodel.dataannotations) (doc)
- [Handle errors in ASP.NET Core APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/error-handling-api) (doc)
- [FluentValidation documentation](https://docs.fluentvalidation.net/) (doc)
