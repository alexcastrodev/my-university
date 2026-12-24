---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"Who can see this document?" In the beginning, it is an `if` in the code. Then there are five services with the same `if`, each one a little different.

The solution is to put the rules in **one place**, which all the services ask: "can Bia read document 30?". It answers yes or no.

It has a price: each question goes through the network. I asked which of 1,000 documents Ana could see:

| How I asked | Time |
|---|---|
| One by one, 1,000 questions | **663 ms** |
| "Which ones can Ana see?", 1 question | **3 ms** |

## Use Cases

- Several services with the same permission rules.
- Sharing, as in Google Drive: with a person, with a team, with a folder.
- Changing a rule without publishing the application again.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with OPA 1.23.3 and OpenFGA 1.23.1 in containers.

### Do you need it?

If you have **one** application, no. The [policies of ASP.NET Core](authentication-and-authorization-fundamentals) are enough, are faster and do not go down.

### Two ways of thinking

| | OPA | OpenFGA |
|---|---|---|
| The question | "do the data obey the rule?" | "is there a path between the two?" |
| Example | same department, before 6 p.m. | Ana is in the team, the team edits the document |
| Who keeps the data | you send it in the question | it keeps it |
| Good for | company rules | sharing |

### A rule in OPA

It is written in a language of its own, Rego:

```text
package docs

default allow := false

allow if input.resource.owner == input.user

allow if {
	input.action == "read"
	input.resource.department == input.department
}
```

That is: the owner can do everything, and whoever is from the same department can read.

### Asking from .NET

```csharp
public record Document(int Id, string Owner, string Department);
public record CanRead : IAuthorizationRequirement;

public class Pdp(HttpClient http)
{
    public async Task<bool> AllowsAsync(string user, string department, string action, Document document, CancellationToken ct)
    {
        var input = new { user, department, action, resource = new { owner = document.Owner, department = document.Department } };
        var response = await http.PostAsJsonAsync("v1/data/docs/allow", new { input }, ct);
        response.EnsureSuccessStatusCode();
        var answer = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        return answer.TryGetProperty("result", out var allowed) && allowed.GetBoolean();
    }
}

public class DocumentHandler(Pdp pdp, ILogger<DocumentHandler> logger) : AuthorizationHandler<CanRead, Document>
{
    protected override async Task HandleRequirementAsync(AuthorizationHandlerContext context, CanRead requirement, Document document)
    {
        try
        {
            var user = context.User;
            if (await pdp.AllowsAsync(user.Identity!.Name!, user.FindFirstValue("department")!, "read", document, default))
                context.Succeed(requirement);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            logger.LogError(e, "Authorization service unavailable");      // without Succeed, the answer is 403
        }
    }
}
```

```csharp
builder.Services.AddHttpClient<Pdp>(c =>
{
    c.BaseAddress = new Uri("http://opa:8181");
    c.Timeout = TimeSpan.FromMilliseconds(300);
});
builder.Services.AddTransient<IAuthorizationHandler, DocumentHandler>();
```

The route does not know that OPA exists. It uses the normal authorization of ASP.NET Core:

```csharp
app.MapGet("/documents/{id}", async (int id, ClaimsPrincipal user, AppDbContext db, IAuthorizationService authorization) =>
{
    var document = await db.Documents.FindAsync(id);
    if (document is null) return Results.NotFound();

    var result = await authorization.AuthorizeAsync(user, document, new CanRead());
    return result.Succeeded ? Results.Ok(document) : Results.Forbid();
});
```

### When it does not answer

This is the most important decision. In the code above, without an answer, nobody enters:

| OPA | Bia, who can | Eva, who cannot |
|---|---|---|
| Working | 200 | 403 |
| Down | 403 | 403 |
| Frozen | 403, in 0.3 s | 403, in 0.3 s |

It is bad for Bia, but the contrary would be worse: during the failure, **everybody would see everything**. And without the 300 ms limit, the frozen one would hold each request for a long time.

### The silent error

I typed the address of the rule wrong. OPA answered **200**, with `{}`. It does not say that the rule does not exist: it only does not bring the `result`. That is why the code treats "it did not come" as "no".

### Sharing in OpenFGA

You describe the relations:

```text
type user

type team
  relations
    define member: [user]

type document
  relations
    define editor: [user, team#member]
    define viewer: [user, team#member] or editor
```

And you write facts: "Ana is a member of the sales team", "the sales team edits document 30". When I asked whether Ana could **see** document 30, it answered yes. Nobody wrote this: it followed the path.

### Lists

Never ask item by item. Use `ListObjects`, which answers everything the person can see at once, and filter in the database. It has a maximum, of 1,000 by default, and does not warn when it cuts.

### Careful with the cache

Keeping the answers for some seconds makes everything faster. But, during this time, whoever **lost** access continues entering. Choose a short time, and do not use a cache in what is sensitive.

## Trade-offs

- **It is one more server that cannot go down.** Run it beside each application, or have more than one copy.
- **In OpenFGA, the facts need to follow your database.** If you delete a person from the team and forget to tell it, they continue entering.
- **Discovering "why was it denied?" is more difficult.** Turn on the record of decisions.

## Documentation Links

- [Resource-based authorization in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/resourcebased) (doc)
- [Policy-based authorization in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/policies) (doc)
- [Filters in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/min-api-filters) (doc)
- [OpenFGA .NET SDK, GitHub](https://github.com/openfga/dotnet-sdk) (doc)
- [Perform a check, OpenFGA](https://openfga.dev/docs/getting-started/perform-check) (doc)
- [Relationship queries: Check, BatchCheck, ListObjects, OpenFGA](https://openfga.dev/docs/interacting/relationship-queries) (doc)
- [Query consistency modes, OpenFGA](https://openfga.dev/docs/interacting/consistency) (doc)
- [Contextual tuples, OpenFGA](https://openfga.dev/docs/interacting/contextual-tuples) (doc)
- [Conditions, OpenFGA](https://openfga.dev/docs/modeling/conditions) (doc)
- [Configure OpenFGA, OpenFGA](https://openfga.dev/docs/getting-started/setup-openfga/configure-openfga) (doc)
- [OPA REST API, Open Policy Agent](https://www.openpolicyagent.org/docs/rest-api) (doc)
- [OPA bundles, Open Policy Agent](https://www.openpolicyagent.org/docs/management-bundles) (doc)
- [OPA decision logs, Open Policy Agent](https://www.openpolicyagent.org/docs/management-decision-logs) (doc)
- [OPA WebAssembly, Open Policy Agent](https://www.openpolicyagent.org/docs/wasm) (doc)
- [Zanzibar: Google's Consistent, Global Authorization System, Google Research](https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/) (doc)
