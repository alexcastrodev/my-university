---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A `PUT` sends the entire object. To change only the e-mail, there is `PATCH`, with a list of **operations**:

```json
[ { "op": "replace", "path": "/email", "value": "ana@new.io" } ]
```

This format is called **JSON Patch**. I connected it directly to the user class, and sent another path:

```text
PATCH  [ {"op":"replace","path":"/isAdmin","value":true} ]
200    {"id":1,"name":"Ana","email":"ana@x.io","isAdmin":true}
```

The client chooses the field, and chose one that should not be theirs. This lesson shows how to use `PATCH` without opening this door.

## Use Cases

- Changing one field of a large object.
- Adding an item to a list, without sending the entire list.
- Changing only if the value is still the expected one.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with the package `Microsoft.AspNetCore.JsonPatch.SystemTextJson`.

### The operations

| `op` | What it does |
|---|---|
| `replace` | Changes the value |
| `add` | Adds. In a list, `/tags/-` is the end |
| `remove` | Takes it out. In a property, it goes back to the default value |
| `copy`, `move` | From one path to another |
| `test` | Only continues if the value is that one |

The client sends it with `Content-Type: application/json-patch+json`. With the common `application/json`, I received 415.

### It stops halfway

I sent two operations. The second is a `test` that fails:

```json
[ { "op": "replace", "path": "/email", "value": "new@x.io" },
  { "op": "test",    "path": "/name",  "value": "Bob" } ]
```

The answer was 400, but the e-mail **had already changed**. `ApplyTo` changes the object while it reads the list, and does not undo.

### The three precautions

```csharp
app.MapPatch("/users/{id}", (int id, JsonPatchDocument<UserPatch> patch) =>
{
    if (patch.Operations.Count > 20) return Results.BadRequest("Too many operations.");
    if (!users.TryGetValue(id, out var user)) return Results.NotFound();

    var copy = new UserPatch { Name = user.Name, Email = user.Email };      // 1. work on a copy

    var errors = new Dictionary<string, string[]>();
    patch.ApplyTo(copy, e => errors[e.Operation.path ?? "patch"] = [e.ErrorMessage]);
    if (errors.Count > 0) return Results.ValidationProblem(errors);

    var problems = new List<ValidationResult>();                            // 2. validate the result
    if (!Validator.TryValidateObject(copy, new ValidationContext(copy), problems, true))
        return Results.ValidationProblem(problems.ToDictionary(
            p => p.MemberNames.First(), p => new[] { p.ErrorMessage! }));

    user.Name = copy.Name!;                                                 // 3. only now change the real one
    user.Email = copy.Email!;
    return Results.Ok(user);
});

public class UserPatch
{
    [Required, MaxLength(20)] public string? Name { get; set; }
    [Required, EmailAddress] public string? Email { get; set; }
}
```

With this, I repeated the attacks:

| I sent | Answer | Did the user change? |
|---|---|---|
| `/isAdmin` | 400, the field does not exist | No |
| Good name and invalid e-mail | 400 | No |
| Good name | 200 | Yes |

The secret is in the type: `JsonPatchDocument<UserPatch>`, and not `<User>`. What is not in `UserPatch` cannot be changed.

The limit of operations is because somebody can send thousands of `copy` of something large, and finish with the memory.

### Do you really need this?

Many times, no. A specific route is simpler, and says what it does:

```csharp
app.MapPut("/users/{id}/email", (int id, ChangeEmail data) => ...);
```

JSON Patch is worth it when the client changes many different fields, or lists.

There is another format, **JSON Merge Patch**, where the client sends only what changed: `{"email": "new@x.io"}`. It is more natural, but ASP.NET Core does not come with it. And be careful if you do it by hand: with a common class, "did not send the field" and "sent `null`" become the same thing.

## Trade-offs

- **`PATCH` cannot always be repeated**: adding to the end of a list twice adds two.
- **Two people changing at the same time** can overwrite each other. A `test` operation or a version number in the database protects.
- **It uses reflection**: the documentation does not recommend it with Native AOT.

## Documentation Links

- [JsonPatch in ASP.NET Core web API, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/web-api/jsonpatch) (doc)
- [What's new in ASP.NET Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
- [JsonPatchDocument<TModel> class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.jsonpatch.systemtextjson.jsonpatchdocument-1) (doc)
- [RFC 6902: JavaScript Object Notation (JSON) Patch, IETF](https://datatracker.ietf.org/doc/html/rfc6902) (doc)
- [RFC 7396: JSON Merge Patch, IETF](https://datatracker.ietf.org/doc/html/rfc7396) (doc)
