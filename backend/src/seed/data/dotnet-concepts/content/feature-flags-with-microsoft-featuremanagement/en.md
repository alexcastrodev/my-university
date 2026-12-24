---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A **feature flag** is a light switch for a function of the system. The new code goes to production turned off. You turn it on when you want, for whoever you want, and turn it off in seconds if something goes wrong.

The most common use is to release it little by little: 10% of the people, then 50%, then everybody. But there are two ways of choosing the 50%, and one of them is a trap. The same person opened the page 12 times:

| Filter | What they saw (1 = new) |
|---|---|
| `Percentage` | 0 1 1 1 0 0 1 0 0 0 1 0 |
| `Targeting` | 0 0 0 0 0 0 0 0 0 0 0 0 |

The first tosses a coin at **each request**. The second chooses **people**, and each one always sees the same.

## Use Cases

- Releasing a delicate change little by little.
- An emergency button: turning off what is giving trouble.
- Showing something first to the test group.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with version 4.8 of the package.

### The simplest

```bash
dotnet add package Microsoft.FeatureManagement.AspNetCore
```

In `appsettings.json`:

```json
{
  "feature_management": {
    "feature_flags": [
      { "id": "NewCheckout", "enabled": true }
    ]
  }
}
```

```csharp
builder.Services.AddFeatureManagement();

app.MapGet("/checkout", async (IVariantFeatureManager features, CancellationToken ct) =>
    await features.IsEnabledAsync("NewCheckout", ct) ? "new" : "old");
```

I changed the file with the application running: the new value was valid in **0.3 seconds**, without a restart.

### Closing a whole route

```csharp
using Microsoft.FeatureManagement.AspNetCore;

app.MapPost("/checkout/express", () => "express checkout").WithFeatureGate("Express");
```

With the flag off, the answer is **404**, as if the route did not exist.

### Choosing people

```json
{
  "id": "NewCheckout",
  "enabled": true,
  "conditions": {
    "client_filters": [
      {
        "name": "Microsoft.Targeting",
        "parameters": {
          "Audience": {
            "Users": [ "ana" ],
            "Groups": [ { "Name": "beta", "RolloutPercentage": 100 } ],
            "DefaultRolloutPercentage": 10
          }
        }
      }
    ]
  }
}
```

It reads: Ana sees it, the whole `beta` group sees it, and 10% of the others see it.

The package needs to know who is asking:

```csharp
public class UserTargeting(IHttpContextAccessor accessor) : ITargetingContextAccessor
{
    public ValueTask<TargetingContext> GetContextAsync()
    {
        var user = accessor.HttpContext!.User;
        return new(new TargetingContext
        {
            UserId = user.Identity?.Name ?? "",
            Groups = user.FindAll(ClaimTypes.Role).Select(c => c.Value)
        });
    }
}
```

```csharp
builder.Services.AddHttpContextAccessor();
builder.Services.AddFeatureManagement().WithTargeting<UserTargeting>();
```

I tested it with 1,000 people:

| Percentage | People with the new one | Who had it and lost it |
|---|---|---|
| 50% | 508 | |
| Raised to 80% | 810 | **0** |

Whoever entered does not leave. That is what a gradual release needs.

And a detail: without a login, everybody has the same empty name, so they all see the same. For visitors, use an identifier kept in a cookie.

### The wrong name

I asked for `NewChekout`, without a `c`. The answer: **false**. No error. The function simply never turns on. Write the names in a single place:

```csharp
public static class Flags
{
    public const string NewCheckout = "NewCheckout";
}
```

### Take the switch off the wall

Each flag doubles the paths of the code: with 5, there are 32 combinations. When the new one is good for everybody:

1. delete the `if` and the old code;
2. publish;
3. delete the flag from the configuration.

In this order. In the other way around, the flag disappears, becomes `false`, and the old code returns to everybody. When creating a flag, already write down the date to remove it.

## Trade-offs

- **It is an `if` in production.** Test the two sides while both exist.
- **A file is only for one application.** For a panel where any person of the team changes it, there are services, such as [Azure App Configuration](/azure-dotnet-concepts/key-vault-and-app-configuration-in-dotnet).
- **It is not permission.** For "only managers can do this", use [authorization](authentication-and-authorization-fundamentals). A flag is temporary.

## Documentation Links

- [Feature management overview, Microsoft Learn](https://learn.microsoft.com/en-us/azure/azure-app-configuration/feature-management-overview) (doc)
- [.NET feature management reference, Microsoft Learn](https://learn.microsoft.com/en-us/azure/azure-app-configuration/feature-management-dotnet-reference) (doc)
- [Quickstart: add feature flags to an ASP.NET Core app, Microsoft Learn](https://learn.microsoft.com/en-us/azure/azure-app-configuration/use-feature-flags-dotnet-core) (doc)
- [Use variant feature flags in an ASP.NET Core app, Microsoft Learn](https://learn.microsoft.com/en-us/azure/azure-app-configuration/use-variant-feature-flags-aspnet-core) (doc)
- [Microsoft.FeatureManagement.AspNetCore, NuGet](https://www.nuget.org/packages/Microsoft.FeatureManagement.AspNetCore) (doc)
- [Feature Toggles, Martin Fowler](https://martinfowler.com/articles/feature-toggles.html) (doc)
- [OpenFeature](https://openfeature.dev/) (doc)
