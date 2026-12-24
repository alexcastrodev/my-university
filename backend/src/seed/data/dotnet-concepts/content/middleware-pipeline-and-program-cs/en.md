---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

These two applications have the same lines. Only the order changes:

| Order | Answer to the browser of another site |
|---|---|
| CORS, and then the login | 204, permitted |
| The login, and then CORS | **401, blocked** |

Before calling the API, the browser asks if it can, and this question goes without login. In the second order, the login refuses the question.

Each request passes through a line of steps, called **middleware**, in the order in which you wrote them. This lesson shows how to read and to assemble this line.

## Use Cases

- Discovering why a route is never called.
- Measuring the time of all the requests in only one place.
- Transforming any error into an organized answer.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### In and out

A middleware does something, calls the next one, and does something more when coming back:

```csharp
app.Use(async (context, next) =>
{
    // on the way in
    await next(context);
    // on the way out
});
```

I put two, A and B, and wrote down the path:

| Request | Path | Answer |
|---|---|---|
| `/hello` | A → B → **route** → B → A | 200 |
| `/hello?deny=1` | A → A | 401 |
| `/nope` | A → B → B → A | 404 |

In the second one, B answered without calling `next`. The route never knew.

### The recommended order

```csharp
app.UseExceptionHandler();     // first, to catch the errors of all the others
app.UseHsts();
app.UseHttpsRedirection();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.MapGames();                // the routes at the end
```

What protects the others comes first. CORS comes before the login, for the reason from the start.

### Two errors that I provoked

**1. `Run` in the middle.** It does not have a `next`: it is the end of the line.

```csharp
app.Run(c => c.Response.WriteAsync("terminal"));   // I forgot it here
app.MapGet("/hello", () => "hello");
```

`/hello` started to answer `terminal`. All the routes disappeared, without any error.

**2. Changing the header too late.** After the answer started to be sent, there is no going back:

```csharp
await next(context);
context.Response.Headers["X-Time"] = "1";   // InvalidOperationException, and the header does not arrive
```

The correct way is to ask to be warned just before:

```csharp
context.Response.OnStarting(() =>
{
    context.Response.Headers["X-Time"] = "1";
    return Task.CompletedTask;
});
await next(context);
```

### Writing a class

```csharp
public class RequestIdMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context, StoreDb db)   // created in each request
    {
        context.Response.Headers["X-Request-Id"] = context.TraceIdentifier;
        await next(context);
    }
}

app.UseMiddleware<RequestIdMiddleware>();
```

The class is created **only once**. So, do not ask for the database in the constructor: ask for it in `InvokeAsync`, as in the example.

### What .NET adds alone

You do not need to write `UseRouting`. And in `Development` it already puts a page with the details of the error. In `Production` it does not, and this is why you need `UseExceptionHandler`.

`dotnet run` uses `Development` because of the `launchSettings.json` file. The published application does not read this file, and is born in `Production`.

## Trade-offs

- **The order is not checked when compiling.** Make a test that calls the API without login and from another site.
- **Middleware runs in all the requests**: something slow there makes everything slow. For only some routes, use a filter: `group.AddEndpointFilter(...)`.
- **Prefer the ready ones**: for errors, CORS, compression and limits, .NET already has them.

## Lab

In this lab you get an app with a maintenance gate, a correlation id middleware and a few endpoints, but the pipeline is incomplete and partly in the wrong order. Your job is to complete and fix it. The core idea is to read `Program.cs` as a pipeline: know what `Use`, `Run` and `Map` do, why order matters, how a short-circuit looks from the outside and how to write a convention-based middleware.

**The scenario**

The tests send requests through the in-memory server and check headers, status codes and bodies.

- `Program.cs`: the maintenance gate (`app.Use`, which answers 503 when `Maintenance:Enabled` is on, except for `/health`, and short-circuits by not calling `next`), the `CorrelationIdMiddleware` registration and the endpoints `/health`, `/hello` and `/boom` (which throws `InvalidOperationException("kaboom")`).
- `CorrelationIdMiddleware.cs`: the convention-based middleware (`InvokeAsync`), still without logic, with the `X-Correlation-Id` header constant.

**What you will do, step by step**

1. **Catch exceptions (TODO-00).** Add an inline middleware (`app.Use`) that wraps the rest of the pipeline in try/catch and answers 500 with the body `caught: <message>`. Decide where it must go so it can see exceptions from everything after it.
2. **Fix the order (TODO-01).** The gate's 503 has no `X-Correlation-Id` header. The two registrations are in the wrong order: fix it so the id is also present on short-circuited responses.
3. **Create a branch (TODO-02).** Map `/branch` to a separate branch (`Map`) whose terminal delegate (`Run`) writes `pathBase=<PathBase> path=<Path>`. This way you see `Path` and `PathBase` change inside the branch.
4. **Implement the middleware (TODO-03).** In `InvokeAsync`, use the request's `X-Correlation-Id` header when present, otherwise generate a new one (a `Guid` in "N" format). Store it in `ctx.Items["CorrelationId"]` and write it to the response header, all BEFORE calling `next`, because once the response starts the headers are read-only.

**How you know you are done**

`dotnet test` is all green. You should be able to explain why the error middleware must come before the others, why the correlation id comes before the gate, and why the header cannot be written after `next`.

**Optional challenges**

- **TODO-04:** register a terminal `app.Run(...)` before the endpoints, see which tests break and remove it.
- **TODO-05:** add a timer middleware that sets `X-Elapsed-Ms` using `Response.OnStarting`. Why can it not set the header after `next`?

**Prerequisites:** basic Minimal APIs, `async`/`await` and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The app compiles in the starter state, and the tests for the required TODOs fail until you complete `Program.cs` and `CorrelationIdMiddleware.cs`.

## Documentation Links

- [ASP.NET Core Middleware, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/middleware/) (doc)
- [Write custom ASP.NET Core middleware, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/middleware/write) (doc)
- [WebApplication and WebApplicationBuilder in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/webapplication) (doc)
- [Use multiple environments in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/environments) (doc)
- [Factory-based middleware activation, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/middleware/extensibility) (doc)
