---
version: 1.3
updatedAt: 2026-12-24
---
## Objective

"The order page is slow." Where? In your code, in the database, in the stock service?

I turned on OpenTelemetry in two services, and made one request. It drew this:

```text
GET /orders              810 ms   ████████████████████
  calculate price         54 ms   █
  GET (call to stock)    713 ms       ██████████████████
    GET /stock           711 ms       ██████████████████
```

The answer is on the screen: the problem is in the **stock**. This drawing is a *trace*, the path of one request. **OpenTelemetry** is the common standard to collect it, and almost all monitoring tools understand it.

## Use Cases

- Discovering which service is slow.
- Receiving a warning when the errors increase.
- Changing monitoring tool without changing the code.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with OpenTelemetry 1.22.

### Three signals

| Signal | Answers | Example |
|---|---|---|
| **Metric** | is something wrong? | 3% of errors in the last 5 minutes |
| **Trace** | where? | in the stock service |
| **Log** | why? | "no connection with the database" |

Normally you use them in this order.

### Turning it on

```bash
dotnet add package OpenTelemetry.Extensions.Hosting
dotnet add package OpenTelemetry.Exporter.OpenTelemetryProtocol
dotnet add package OpenTelemetry.Instrumentation.AspNetCore
dotnet add package OpenTelemetry.Instrumentation.Http
```

```csharp
builder.Services.AddOpenTelemetry()
    .ConfigureResource(r => r.AddService("orders"))
    .WithTracing(t => t
        .AddAspNetCoreInstrumentation()
        .AddHttpClientInstrumentation()
        .AddSource("Shop.Orders"))                // without this, your own do not appear
    .WithMetrics(m => m
        .AddAspNetCoreInstrumentation()
        .AddHttpClientInstrumentation()
        .AddMeter("Shop.Orders"))                 // the same
    .WithLogging()
    .UseOtlpExporter();
```

Without writing anything else, the routes, the calls by `HttpClient` and the times already appear.

### Seeing on your computer

The Aspire panel is free and runs in a container:

```bash
docker run --rm -p 18888:18888 -p 4317:18889 mcr.microsoft.com/dotnet/aspire-dashboard
```

The terminal shows a link to enter, with a code. Then run the application with the address:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317 dotnet run
```

In production, only this address changes.

### How do the two services become one drawing?

When calling the other, `HttpClient` sends a header along, `traceparent`, with the number of the trace. The other one continues the same number. You do nothing, as long as both have OpenTelemetry. The [logs](ilogger-categories-levels-filtering-and-scopes) also receive this number.

### Your own steps and counters

```csharp
public static class Telemetry
{
    public static readonly ActivitySource Source = new("Shop.Orders");
    static readonly Meter Meter = new("Shop.Orders");
    public static readonly Counter<long> Created = Meter.CreateCounter<long>("shop.orders.created");
}
```

```csharp
using (var activity = Telemetry.Source.StartActivity("calculate price"))
{
    activity?.SetTag("order.id", order.Id);
    await CalculatePriceAsync(order);
}

Telemetry.Created.Add(1, new KeyValuePair<string, object?>("country", order.Country));
```

The `?` is necessary: if nobody is listening, `StartActivity` returns `null`.

The most common mistake is to forget the `AddSource`. I did this: the "calculate price" line disappeared from the drawing, with no error or warning.

### The mistake that costs money

In a metric, each different value of a label becomes a new line to keep. By country, there are few. I put the **number of the user**, with 5,000 users:

| | |
|---|---|
| Lines created | 2,001 |
| Users mixed in a single line, "the others" | **3,000** |

OpenTelemetry stops at 2,000, to protect the memory, and from there on you cannot tell one from the other. The number of the user goes in the trace or in the log, never in the metric.

### Not keeping everything

With many requests, keep only a part of the traces, for example 10%:

```csharp
.SetSampler(new ParentBasedSampler(new TraceIdRatioBasedSampler(0.1)))
```

The `ParentBased` makes all the services keep the same ones. Otherwise, the drawings would have holes. The metrics continue counting everything.

## Trade-offs

- **A trace shows where, and not always why.** Inside a slow block of code, you need a [profiler](diagnosing-production-with-dotnet-trace-dump-and-gcdump).
- **The bill grows with the volume.** Begin with what comes ready, and add your own only where there was a doubt.
- **Careful with personal data**: addresses and labels go to the monitoring tool, and many people see them.

## Documentation Links

- [.NET Observability with OpenTelemetry, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/observability-with-otel) (doc)
- [Creating Metrics, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/metrics-instrumentation) (doc)
- [Add distributed tracing instrumentation, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/distributed-tracing-instrumentation-walkthroughs) (doc)
- [Compare metric APIs, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/compare-metric-apis) (doc)
- [ASP.NET Core metrics, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/metrics/overview?view=aspnetcore-10.0) (doc)
- [OpenTelemetry semantic conventions](https://opentelemetry.io/docs/specs/semconv/) (doc)
- [What's new in .NET 11 libraries, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/libraries) (doc)
- [TracingServiceExtensions.AddTracing, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.extensions.dependencyinjection.tracingserviceextensions.addtracing) (doc)
- [ITracingBuilder interface, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.extensions.diagnostics.tracing.itracingbuilder) (doc)
