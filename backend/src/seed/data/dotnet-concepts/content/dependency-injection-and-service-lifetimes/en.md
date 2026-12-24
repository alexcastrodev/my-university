---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

An object should be new in each request. I kept it, without noticing, inside another one that lives forever:

| Environment | What happened |
|---|---|
| `Development` | The application **did not open**, and explained the error |
| `Production` | It opened. Two different requests received the **same** object |

If in it there was the logged-in user, the second person would see the data of the first.

This lesson shows how .NET creates your objects, and how to choose how long each one lives.

## Use Cases

- Using the database in a route without creating the connection by hand.
- Exchanging the real e-mail for a fake one in the tests.
- Sharing data only inside the same request.

## Deep Dive

I ran the examples on .NET 10.0.16 and 11.0.1.

### Asking, and not creating

This class creates what it uses, and nobody can exchange it:

```csharp
public class OrderService
{
    private readonly EmailSender _email = new("smtp.shop.com");
}
```

This one **asks**, in the constructor:

```csharp
public class OrderService(IEmailSender email) { /* ... */ }
```

Now you only say once which one to use, before the `Build`:

```csharp
builder.Services.AddSingleton<IEmailSender, SmtpEmailSender>();
builder.Services.AddScoped<OrderService>();

app.MapPost("/orders", (OrderService orders) => ...);
```

.NET sees that the route needs an `OrderService`, that it needs an `IEmailSender`, and creates everything. This is **dependency injection**.

### How long does each one live?

| Registration | A new object | Use for |
|---|---|---|
| `AddTransient` | Every time somebody asks | Small helpers, without data |
| `AddScoped` | **In each request** | Database, data of the user |
| `AddSingleton` | Only once | Caches, HTTP clients |

I asked for a scoped one twice in the same request: it was the same. In another request: a new one.

`AddDbContext` is already scoped, and it is on purpose: an EF Core context does not support two uses at the same time.

### The object that got stuck

```csharp
builder.Services.AddScoped<RequestState>();
builder.Services.AddSingleton<Cache>();

class Cache(RequestState state) { }     // lives forever, and holds one of a request
```

In `Development`, .NET checks this when opening:

```text
Cannot consume scoped service 'RequestState' from singleton 'Cache'.
```

In `Production` the check is off. Turn it on always:

```csharp
builder.Host.UseDefaultServiceProvider(o =>
{
    o.ValidateScopes = true;
    o.ValidateOnBuild = true;
});
```

**The rule: one that lives long cannot ask for one that lives little.**

### Outside a request

A task that runs in the background has no request. It creates its own scope:

```csharp
using var scope = app.Services.CreateScope();
var db = scope.ServiceProvider.GetRequiredService<StoreDb>();
```

When leaving the `using`, everything that was created in it is closed.

### Two of the same type

Give a name to each one:

```csharp
builder.Services.AddKeyedSingleton<IPayment, CardPayment>("card");
builder.Services.AddKeyedSingleton<IPayment, PixPayment>("pix");

app.MapPost("/pay", ([FromKeyedServices("pix")] IPayment payment) => ...);
```

## Trade-offs

- **You do not need an interface for everything**: `AddScoped<OrderService>()` works. Create one when there are two versions, or when you will exchange it in a test.
- **A singleton is used by many requests at the same time**: do not keep in it a value that changes, without protection.
- **Do not ask for `IServiceProvider`** to look for things inside. It hides what the class needs, and the error only appears when running.
- **.NET closes what it created**, at the end of the request. What you created yourself and handed over with `AddSingleton(object)`, you close.

## Lab

In this lab you get a set of game store services and an `AddGameStoreServices` that registers nothing, so every test that resolves a service fails. Your job is to work out the lifetime each service needs, register it with the right one, fix the single class that cannot be a singleton as written and create a scope by hand for code that runs outside a request. The core idea is to feel what transient, scoped and singleton mean in practice and what a captive dependency is.

**The scenario**

The tests build the provider with `ValidateScopes` and `ValidateOnBuild` turned on, the same checks ASP.NET Core applies in `Development`. So a lifetime mistake becomes an exception when the provider is built.

- `Services.cs`: `RequestState` and `FakeDb` (each with its own `Guid`; `FakeDb` also knows whether it was seeded and disposed), `ISystemClock`/`SystemClock`, `ReceiptNumberGenerator`, the `CatalogReader` (which holds a `FakeDb`) and, for the optional part, `IPaymentGateway` with `StripeGateway` and `PaypalGateway`, and the `CheckoutService`.
- `ServiceRegistration.cs`: `AddGameStoreServices`, empty, with the registration TODOs.
- `StartupTasks.cs`: `SeedDatabase(IServiceProvider root)`, which runs outside any request.

**What you will do, step by step**

1. **Register by lifetime (TODO-00, TODO-01 and TODO-02).** `RequestState` and `FakeDb` must live exactly one request (scoped). `ISystemClock` with `SystemClock` is stateless and shared by everyone (singleton). `ReceiptNumberGenerator` must hand out a new instance on every request for it (transient).
2. **Provoke and fix the captive dependency (TODO-03).** Register `CatalogReader` as a singleton and run the tests. Read the exception about the scoped service and then fix the class in `Services.cs`: make it depend on `IServiceScopeFactory`, create a scope inside `Lookup()`, resolve the `FakeDb` from that scope and dispose the scope afterwards. That way each lookup uses a fresh `FakeDb`.
3. **Create the scope by hand (TODO-04).** In `StartupTasks.SeedDatabase`, create a scope, resolve the `FakeDb` from the scope's provider, call `Seed()` and return the instance. The scope must be disposed when the method ends, which also disposes the `FakeDb`.

**How you know you are done**

`dotnet test` is all green. You should be able to explain why a singleton cannot hold a scoped service, why the test provider reports it already at build time, and why the `FakeDb` returned by `SeedDatabase` shows up as seeded and already disposed.

**Optional challenges**

- **TODO-05:** register `StripeGateway` and `PaypalGateway` as keyed singletons (`"stripe"` and `"paypal"`), `CheckoutService` as scoped, and make `CheckoutService` ask for the `"stripe"` one with `[FromKeyedServices]`.
- **TODO-06:** switch `ValidateOnBuild` and `ValidateScopes` off in the test helper and run again. Which test still catches the captive dependency?

**Prerequisites:** constructor injection, `IServiceCollection` and `IServiceProvider`, and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. In the starter state nothing is registered, so the tests fail, and each TODO is marked in a comment in `ServiceRegistration.cs`, `Services.cs` and `StartupTasks.cs`.

## Documentation Links

- [Dependency injection in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/dependency-injection) (doc)
- [Dependency injection in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/dependency-injection) (doc)
- [Dependency injection guidelines, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/dependency-injection-guidelines) (doc)
- [Dependency injection in Minimal APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding#explicit-parameter-binding) (doc)
- [Scrutor, assembly scanning and decoration for the built-in container](https://github.com/khellang/Scrutor) (doc)
