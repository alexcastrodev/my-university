---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A log is the diary of the application. You will open it on the worst day, with a customer waiting, to answer: "what happened with order 42?".

These two lines write exactly the same text:

```csharp
public class OrderService(ILogger<OrderService> logger)
{
    public void Place(int id, decimal total)
    {
        logger.LogInformation("Order {OrderId} placed, total {Total}", id, total);    // good
        logger.LogInformation($"Order {id} placed, total {total}");                    // bad
    }
}
```

But look at what is kept beside the text:

| | Text | Fields |
|---|---|---|
| First | Order 42 placed, total 9.9 | `OrderId=42`, `Total=9.9` |
| Second, with `$` | Order 42 placed, total 9.9 | **none** |

With the first, you ask the log tool for "everything with `OrderId` 42". With the second, only by searching in the text.

## Use Cases

- Discovering what happened in production.
- Turning on more details in one part of the system, for some minutes.
- Reducing the bill of the log tool.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### The levels

| Level | Use for |
|---|---|
| `Debug` | details for whoever programs |
| `Information` | something normal happened |
| `Warning` | strange, but it continued |
| `Error` | this operation failed |
| `Critical` | the application is in danger |

There is also `Trace`, more detailed than `Debug`.

### Choosing what appears

Each logger has a **category**: with `ILogger<OrderService>`, it is the full name of the class, such as `Shop.Orders.OrderService`. You choose by the beginning of the name, in `appsettings.json`:

```json
{
  "Logging": {
    "LogLevel": {
      "Default": "Warning",
      "Shop": "Information",
      "Shop.Payments": "Error"
    }
  }
}
```

The longest name that fits wins:

| Category | From this level on |
|---|---|
| `Shop.Orders.OrderService` | Information |
| `Shop.Payments.Card` | Error |
| `Other` | Warning |
| `Shopping.Cart` | **Information** |

The last one is a surprise: "Shopping" begins with "Shop".

### Changing without publishing

I changed the file with the application running, and the new level was valid in **0.3 seconds**. In a container, you can use a variable, but this one needs a restart:

```bash
docker run -e Logging__LogLevel__Shop.Payments=Debug shop
```

### Scopes: writing the number once

Everything inside the `using` receives the `OrderId`, even without mentioning it:

```csharp
using (logger.BeginScope(new Dictionary<string, object> { ["OrderId"] = id }))
{
    logger.LogInformation("Payment approved");
    logger.LogInformation("Email sent");
}
```

To see it in the console, turn on `IncludeScopes`:

```csharp
builder.Logging.AddJsonConsole(o => o.IncludeScopes = true);
```

### Exceptions

```csharp
logger.LogError(exception, "Payment failed for {OrderId}", id);      // good: with the place of the error
logger.LogError("Payment failed: " + exception.Message);             // bad: only the message
```

The exception goes **first**, outside the text. In the second form, you lose the line where it happened.

### Turned off, but not free

I turned off the `Debug` and called it a million times:

| How | Time per call | Memory |
|---|---|---|
| With `$` | 217 ns | 104 bytes |
| With fields | 105 ns | 96 bytes |
| With `[LoggerMessage]` | **4 ns** | **0** |

In the first ones, .NET prepares everything to then throw it away. In a common route it makes no difference. In code that runs all the time, use the third:

```csharp
static partial class Log
{
    [LoggerMessage(LogLevel.Debug, "Order {OrderId} placed, total {Total}")]
    public static partial void Placed(ILogger logger, int orderId, decimal total);
}

Log.Placed(logger, id, total);
```

### What never to write

Passwords, tokens, card numbers. And think well before writing an e-mail or a document: many people read the log, and it stays kept for a long time.

## Trade-offs

- **Too much log hides what matters**, and costs money. If a message helped nobody in a year, remove it.
- **The log tells one story at a time.** For "how many errors per minute?" and "where was the time spent?", there are [metrics and traces](opentelemetry-logs-metrics-and-traces).
- **The .NET log does not write to a file.** In a container, the console is enough. If you need a file, see [Serilog](structured-logging-with-serilog-and-log-sinks).

## Documentation Links

- [Logging in C# and .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/logging/overview) (doc)
- [Compile-time logging source generation, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/logging/source-generation) (doc)
- [Logging providers in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/logging/providers) (doc)
- [CA2254: Template should be a static expression, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/quality-rules/ca2254) (doc)
- [Data redaction in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/data-redaction) (doc)
- [Logging in .NET and ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/logging/?view=aspnetcore-10.0) (doc)
