---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The [.NET log](ilogger-categories-levels-filtering-and-scopes) writes in the console, and that is all. **Serilog** is a library that takes the same messages and delivers them to other places: a file, a log tool, a database. Your code continues using `ILogger`; only the delivery person changes.

In the configuration, I wrote `Consle` in the place of `Console`:

| | Result |
|---|---|
| Did the application start? | yes |
| Did the routes answer? | yes |
| Lines of log | **0** |
| Error message | **none** |

Serilog never knocks down your application because of a log. It is a good choice, but you need to know how to listen to its complaints.

## Use Cases

- Writing in a file, with a new one each day.
- Having one line per request, and not four.
- Hiding personal data in the same place for the whole application.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with Serilog.AspNetCore 11.0.1.

### Turning it on

```bash
dotnet add package Serilog.AspNetCore
```

```csharp
builder.Services.AddSerilog((services, logger) => logger
    .ReadFrom.Configuration(builder.Configuration)
    .Enrich.FromLogContext()
    .Destructure.ByTransforming<Customer>(c => new { c.Id, Email = c.Email[0] + "***" }));

var app = builder.Build();
app.UseSerilogRequestLogging();
```

Prefer the version with the same number as your .NET. On .NET 10, version 11 brought a package that the compiler pointed out as vulnerable (`NU1903`).

### Where the lines go

Each destination is called a **sink**. You choose them in `appsettings.json`:

```json
{
  "Serilog": {
    "MinimumLevel": {
      "Default": "Information",
      "Override": { "Microsoft.AspNetCore": "Warning" }
    },
    "WriteTo": [
      {
        "Name": "Console",
        "Args": { "formatter": "Serilog.Formatting.Compact.CompactJsonFormatter, Serilog.Formatting.Compact" }
      },
      {
        "Name": "File",
        "Args": { "path": "logs/shop-.log", "rollingInterval": "Day", "retainedFileCountLimit": 7 }
      }
    ]
  }
}
```

The file changes every day, and only the last 7 stay. Attention: the old section, `Logging`, is not used any more. The levels are now in `Serilog`.

### Listening to the complaints

```csharp
Serilog.Debugging.SelfLog.Enable(Console.Error);
```

Put this as the **first** line of `Program.cs`. With it, the wrong name appeared:

```text
Unable to find a method called Consle. Candidate methods are: ...
```

And another silent loss appeared too: a message with two fields and only one value. The line did not come out, and the route continued answering. The compiler warns about it, with `CA2017`: do not turn this warning off.

### One line per request

By default, .NET writes 4 lines for each request, if you leave it in `Information`. With `UseSerilogRequestLogging`, it is only one, with everything:

```text
HTTP GET /orders/42 responded 200 in 4.8846 ms
```

### Fields that go along

```csharp
app.Use(async (context, next) =>
{
    using (LogContext.PushProperty("Tenant", context.Request.Headers["X-Tenant"].ToString()))
        await next(context);
});
```

From here on, every line of this request has the `Tenant`. And one came alone: the **trace id**, which joins the lines of the same request, even between services.

### Objects: the at sign

| I wrote | Was kept |
|---|---|
| `{Customer}` | a text, `Customer { Id = 5, Email = ana@example.com }` |
| `{@Customer}` | an object, with `Id` and `Email` separated |

The at sign is useful, and dangerous: it takes **everything** that is in the object. That is why the configuration above has a `ByTransforming`, which exchanged the e-mail for `a***`.

But it is only valid with the at sign. In `{Customer}`, the full e-mail continued appearing. With personal data, the safest is to write only the `Id`.

### Do not lose the last lines

Some sinks keep the lines and send them in groups. If the program closes suddenly, the last ones, which explain why, are lost. In a web application, `AddSerilog` takes care of this on a normal closing. In a console program, finish with `Log.CloseAndFlush()`.

## Trade-offs

- **It is one more dependency.** If you only write in the console of a container, the .NET log is enough.
- **A file inside a container disappears with it.** There, write to the console, and let the platform collect it.
- **To send to an observability tool**, consider [OpenTelemetry](opentelemetry-logs-metrics-and-traces), which also takes metrics and traces.

## Documentation Links

- [Structured Data, Serilog wiki](https://github.com/serilog/serilog/wiki/Structured-Data) (doc)
- [serilog-aspnetcore, GitHub](https://github.com/serilog/serilog-aspnetcore) (doc)
- [serilog-settings-configuration, GitHub](https://github.com/serilog/serilog-settings-configuration) (doc)
- [serilog-sinks-file, GitHub](https://github.com/serilog/serilog-sinks-file) (doc)
- [serilog-formatting-compact, GitHub](https://github.com/serilog/serilog-formatting-compact) (doc)
- [serilog-sinks-opentelemetry, GitHub](https://github.com/serilog/serilog-sinks-opentelemetry) (doc)
- [Logging in C# and .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/logging/overview) (doc)
- [Data redaction in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/data-redaction) (doc)
