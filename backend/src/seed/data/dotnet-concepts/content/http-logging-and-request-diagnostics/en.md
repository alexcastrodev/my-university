---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A login was failing, and I turned on the log of everything that arrives:

```text
Path: /login
Authorization: [Redacted]
RequestBody: {"user":"ana","password":"hunter2"}
StatusCode: 200
```

.NET hid the `Authorization` header, but wrote the entire body, **with the password**. Now it is in the file, in the backup of the file, and in the tool that reads the logs.

This lesson shows how to see the requests with care.

## Use Cases

- Discovering why a client receives a 400.
- Having a list of who accessed what.
- Following one request in the middle of thousands.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### Turning it on

```csharp
builder.Services.AddHttpLogging();

var app = builder.Build();
app.UseHttpLogging();
```

Only with this, **nothing appears**. The template hides the messages of ASP.NET Core below `Warning`, and these are `Information`. Release them in `appsettings.json`:

```json
{
  "Logging": {
    "LogLevel": {
      "Microsoft.AspNetCore": "Warning",
      "Microsoft.AspNetCore.HttpLogging.HttpLoggingMiddleware": "Information"
    }
  }
}
```

### What it writes

| | Default | `HttpLoggingFields.All` |
|---|---|---|
| Path, method, status | Yes | Yes |
| Headers | Yes, the unknown ones as `[Redacted]` | Same |
| Duration | No | Yes |
| **Bodies** | No | **Yes, with everything inside** |
| What comes after the `?` | No | **No** |

What comes after the `?` stays out even in `All`, because it is common to have a token there. To include it, ask for `RequestQuery`.

A good choice for every day, in only one message per request:

```csharp
builder.Services.AddHttpLogging(o =>
{
    o.LoggingFields = HttpLoggingFields.RequestMethod | HttpLoggingFields.RequestPath
                    | HttpLoggingFields.ResponseStatusCode | HttpLoggingFields.Duration;
    o.CombineLogs = true;
});
```

### An error that appeared as 200

My route threw an exception. The client received 500, and the log said something else:

| Order in `Program.cs` | The log says |
|---|---|
| `UseExceptionHandler`, then `UseHttpLogging` | **200** |
| `UseHttpLogging`, then `UseExceptionHandler` | 500 |

Put the log **first**. Then it sees the answer already transformed into an error. Without any `UseExceptionHandler`, it also says 200.

### Turning it off in one route

A health check is called all the time, and only fills the log:

```csharp
app.MapGet("/health", () => "ok").WithHttpLogging(HttpLoggingFields.None);
```

In my test, `/health` did not appear.

### The other log keeps the "?"

There is also `AddW3CLogging`, which writes files in a format that old tools read:

```text
GET /search ?q=segredo 200 6.6401
GET /health - 200 0.2427
```

Look: here the `?q=segredo` **appears**, and `/health` too, even turned off above. They are two separate systems, with different defaults. It also keeps the IP address of the person, which in many countries is personal data.

### Following one request

Each request has a **trace id**. Turn on the scopes, and it appears in all the lines, including yours:

```json
{ "Logging": { "Console": { "IncludeScopes": true } } }
```

```text
=> ... TraceId:0af7651916cd43dd8448eb211c80319c, ... => RequestPath:/api/orders ...
before
```

If the client sends the `traceparent` header, the same number crosses all the services. It is the base of [distributed tracing](opentelemetry-logs-metrics-and-traces).

### When you really need the body

1. Turn it on for only one route, with `.WithHttpLogging(...)`.
2. Never on login, payment or personal data.
3. Use a small limit: `o.RequestBodyLogLimit = 1024`.
4. Turn it off when you finish.

## Trade-offs

- **The limit does not protect**: a password usually fits in the first 1,024 bytes.
- **The answer leaks too**: if the route returns what it received, hiding the input does not help.
- **It costs time and disk.** Bodies most of all. In a very busy API, prefer [metrics](opentelemetry-logs-metrics-and-traces).

## Documentation Links

- [HTTP logging in .NET and ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/http-logging/) (doc)
- [W3CLogger in .NET and ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/w3c-logger/) (doc)
- [Logging in .NET and ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/logging/) (doc)
- [Compile-time logging source generation, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/logger-message-generator) (doc)
- [Data redaction in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/data-redaction) (doc)
- [Trace Context, W3C Recommendation](https://www.w3.org/TR/trace-context/) (doc)
