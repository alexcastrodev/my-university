---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

By default, the errors of an API come **empty**: only the number, and nothing more. I added one line at a time:

| Lines | Route that does not exist | Route that throws an exception |
|---|---|---|
| None | 404, empty | 500, empty |
| `AddProblemDetails` | 404, empty | 500, empty |
| + `UseStatusCodePages` | 404 **with JSON** | 500, empty |
| + `UseExceptionHandler` | 404 with JSON | 500 **with JSON** |

You need the three. With only the first, nothing changes, and there is no warning.

This lesson shows how to assemble this, and how to transform your own exceptions into the correct answer.

## Use Cases

- Letting the front end treat all the errors in the same way.
- Transforming "game not found" into 404, in only one place.
- Not leaking internal information.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### The three lines

```csharp
builder.Services.AddProblemDetails();

var app = builder.Build();
app.UseExceptionHandler();      // exceptions
app.UseStatusCodePages();       // 404, 400 and others without a body
```

```json
{
  "type": "https://tools.ietf.org/html/rfc9110#section-15.5.5",
  "title": "Not Found",
  "status": 404,
  "traceId": "00-9be57bb681b3b0f4..."
}
```

This format is a standard, the **RFC 9457**, and many libraries already know how to read it. The `traceId` helps you to find the same request in the log.

### The password did not leak

My route failed like this:

```csharp
throw new InvalidOperationException("Server=db;Password=hunter2");
```

The client received only `"status": 500` and a generic title. The message stayed in the log.

It would leak if **you** put `exception.Message` in the answer. Only do this with exceptions that you wrote for the client to read.

### Your exceptions

```csharp
public class GameNotFoundException(int id) : Exception($"Game {id} not found");

public class DomainErrors(IProblemDetailsService problems) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(
        HttpContext context, Exception exception, CancellationToken ct)
    {
        if (exception is not GameNotFoundException) return false;   // not mine, pass it on

        context.Response.StatusCode = 404;
        return await problems.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = context,
            ProblemDetails = { Status = 404, Title = "Game not found", Detail = exception.Message }
        });
    }
}

builder.Services.AddExceptionHandler<DomainErrors>();
```

| Route throws | Before | After |
|---|---|---|
| `GameNotFoundException` | 500 | **404**, "Game 42 not found" |
| Any other | 500 | 500, generic |

You can register many. They are called in order, until one returns `true`.

### Two surprises

**1. The handled exception disappears from the log.** Since .NET 10, what your class resolved is not registered as an error. For a "not found", great. For a database that did not respond, write in the log yourself.

**2. A browser receives an empty body.** I asked with `Accept: text/html`, and the 500 came without anything. The JSON only goes to who accepts JSON.

### The same information in all of them

```csharp
builder.Services.AddProblemDetails(o => o.CustomizeProblemDetails = c =>
{
    c.ProblemDetails.Instance = c.HttpContext.Request.Path;
    c.ProblemDetails.Extensions["service"] = "games-api";
});
```

## Trade-offs

- **Do not use an exception for what is normal.** A game that does not exist, in a search, is `Results.NotFound()`: faster, and easier to follow.
- **The client should not compare the `title`**: it changed between .NET 10 and 11, from "An error occurred..." to "Internal Server Error". Use `status`, or a `type` of yours.
- **Test the three cases**: a 404, a 400 and an exception. It is easy to lose one of them.

## Lab

In this lab you get an API with four failure scenarios that today return empty bodies or whatever the host decides. Your job is to wire up the problem details service, the exception handler middleware, status code pages and an `IExceptionHandler` that maps your own exception types. The core idea is to make a 404, an unknown route, a timeout and an unhandled exception all answer with the same `application/problem+json` shape, without leaking exception messages to clients.

**The scenario**

- `Program.cs`: registers the services and the pipeline (with TODOs) and maps `/games/{id:int}` (only id 1 exists, the others throw `GameNotFoundException`), `/timeout` (throws a `TimeoutException` with an internal host in the message) and `/boom` (throws an `InvalidOperationException` with `password=secret123` in the message).
- `GameNotFoundException.cs`: the domain exception, with the message `Game {id} not found`.
- `DomainExceptionHandler.cs`: an `IExceptionHandler` with a `switch` that decides status and title. It returns `false` for what is not its own and writes with `IProblemDetailsService`. Only our own exception messages are safe to show in `Detail`.

The tests run in the `Production` environment and check the content type, `Instance`, `Retry-After` and that no secret leaks.

**What you will do, step by step**

1. **Register problem details (TODO-00).** In `Program.cs`, call `AddProblemDetails` and customize it so that every document gets `Instance` set to the request path (when not already set).
2. **Register and enable the handler (TODO-01 and TODO-02).** Register `DomainExceptionHandler` as an exception handler and add the exception handler middleware, so thrown exceptions become responses.
3. **Give empty responses a body (TODO-03).** Add status code pages. Registering the service alone does not write a body for an unknown route: find out which middleware asks for it.
4. **Map the exceptions (TODO-04 and TODO-05).** In the `switch` of `DomainExceptionHandler`, `GameNotFoundException` becomes `(404, "Game not found")` and `TimeoutException` becomes `(503, "Service temporarily unavailable")`.
5. **Say when to retry (TODO-06).** For the timeout, which is temporary, send a `Retry-After` header of 5 seconds.

**How you know you are done**

`dotnet test` is all green. You should be able to explain why `/boom` answers a generic 500 without the exception message, why the handler returns `false` for unknown exceptions and why `AddProblemDetails` alone does not cover the unknown route.

**Optional challenges**

- **TODO-07:** request `/boom` with `curl` using `Accept: text/html` and compare it with `Accept: application/json`. What does the default writer do?
- **TODO-08:** replace the `return false` for unknown exceptions with `return true` without writing anything. What does the client receive?

**Prerequisites:** basic Minimal APIs, middleware order (the pipeline lab) and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The app compiles in the starter state and the tests fail until you complete the TODOs marked in comments in `Program.cs` and `DomainExceptionHandler.cs`.

## Documentation Links

- [Handle errors in ASP.NET Core APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/error-handling-api) (doc)
- [Handle errors in ASP.NET Core, IExceptionHandler, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/error-handling) (doc)
- [IExceptionHandler interface, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.diagnostics.iexceptionhandler) (doc)
- [IProblemDetailsService interface, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.http.iproblemdetailsservice) (doc)
- [Problem Details for HTTP APIs, RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) (doc)
