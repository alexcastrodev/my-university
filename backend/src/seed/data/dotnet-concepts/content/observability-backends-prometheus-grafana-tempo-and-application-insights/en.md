---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

[OpenTelemetry](opentelemetry-logs-metrics-and-traces) collects data from your application. But who keeps them, draws the graphs and wakes you up when there is a problem?

This lesson shows the most used free set, and an Azure service. And a decision that everybody has to make, because keeping everything is expensive. I made 1,000 requests, with 50 errors, and kept the traces in three ways:

| Way | Traces kept | Errors kept |
|---|---|---|
| Everything | 1,000 | 50 |
| 10%, by draw at the beginning | 81 | **5** |
| Errors, slow ones and 10% of the rest | 220 | **50** |

The third one keeps little, and exactly what you will look for.

## Use Cases

- Choosing where to send the data of a new application.
- Going from a point on a graph to the log of that request.
- Reducing the monitoring bill.

## Deep Dive

I ran this lab on .NET 10, with all the servers in containers. I did not run Application Insights.

### Who is who

| Piece | Keeps | Think of it as |
|---|---|---|
| **Prometheus** | metrics | the thermometer |
| **Tempo** | traces | the map of the path |
| **Loki** | logs | the diary |
| **Grafana** | nothing: it shows the other three | the window |
| **Collector** | nothing: it receives and distributes | the mailman |

### Why a mailman?

The application sends everything to a single address, the Collector. If tomorrow you change Tempo for another, you change the Collector, and not twenty applications:

```yaml
receivers:
  otlp:
    protocols:
      grpc: { endpoint: 0.0.0.0:4317 }
processors:
  memory_limiter: { check_interval: 1s, limit_mib: 400 }
  batch: {}
exporters:
  otlp/tempo: { endpoint: "tempo:4317", tls: { insecure: true } }
  otlphttp/prometheus: { endpoint: "http://prometheus:9090/api/v1/otlp" }
  otlphttp/loki: { endpoint: "http://loki:3100/otlp" }
service:
  pipelines:
    traces:  { receivers: [otlp], processors: [memory_limiter, batch], exporters: [otlp/tempo] }
    metrics: { receivers: [otlp], processors: [memory_limiter, batch], exporters: [otlphttp/prometheus] }
    logs:    { receivers: [otlp], processors: [memory_limiter, batch], exporters: [otlphttp/loki] }
```

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4317 dotnet Shop.dll
```

### Three questions to begin with

In Prometheus, you ask with a language of its own, PromQL. How many requests per second, by route?

```promql
sum by (http_route) (rate(http_server_request_duration_seconds_count[5m]))
```

What part of them gives an error?

```promql
sum(rate(http_server_request_duration_seconds_count{http_response_status_code=~"5.."}[5m]))
  / sum(rate(http_server_request_duration_seconds_count[5m]))
```

In how much time do 95% finish?

```promql
histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket[5m])))
```

The last one is an estimate. Prometheus keeps intervals, such as "between 0.25 and 0.5 second". In my test, it answered 0.375, which is only the middle of the interval.

### From the graph to the cause

In Grafana, you can connect the three. I followed a slow request:

1. **metric**: the time went up, and one of the points was 0.301 s;
2. **trace** of this point: 300.8 ms were in the stock service;
3. **log** of the same trace: the exact line.

What joins everything is the number of the trace. For the point on the graph to have it (it is called an *exemplar*), turn it on in both:

```bash
OTEL_METRICS_EXEMPLAR_FILTER=trace_based dotnet Shop.dll
prometheus --enable-feature=exemplar-storage --web.enable-otlp-receiver
```

### Keeping only what matters

The draw at the beginning does not know yet whether there will be an error. The Collector can wait for the request to finish, and then decide:

```yaml
processors:
  tail_sampling:
    decision_wait: 5s
    policies:
      - { name: errors, type: status_code, status_code: { status_codes: [ERROR] } }
      - { name: slow, type: latency, latency: { threshold_ms: 200 } }
      - { name: sample, type: probabilistic, probabilistic: { sampling_percentage: 10 } }
```

It is called *tail sampling*. The price: it keeps everything in memory during the wait, and all the pieces of the same trace need to go to the same Collector. With only one, there is nothing to do.

### Application Insights

It is the Azure service that does everything together, without servers of yours:

```csharp
builder.UseMicrosoftOpenTelemetry(o => o.Exporters = ExportTarget.AzureMonitor);
```

The package is `Microsoft.OpenTelemetry`, and the address goes in the variable `APPLICATIONINSIGHTS_CONNECTION_STRING`. You pay for the volume. If you use the old SDK, `Microsoft.ApplicationInsights` 2.x, plan the change: it retires on March 31, 2027.

| | Free set | Application Insights |
|---|---|---|
| Who takes care | you | Microsoft |
| You pay for | the machines and your time | the data sent |
| Good for | teams with someone for infrastructure | whoever is already on Azure |

As the code uses OpenTelemetry, changing later is simple.

## Trade-offs

- **They are five programs more to take care of.** For a small team, a paid service may be cheaper than your time.
- **The monitoring cannot fall together with what it monitors.** Leave it on another machine.
- **An alert that nobody attends is worse than none.** Begin with two: many errors, and very slow.

## Documentation Links

- [OpenTelemetry for .NET, opentelemetry.io](https://opentelemetry.io/docs/languages/dotnet/) (doc)
- [OpenTelemetry Collector, opentelemetry.io](https://opentelemetry.io/docs/collector/) (doc)
- [Tail sampling processor, GitHub](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/processor/tailsamplingprocessor) (doc)
- [OpenTelemetry Exporter Prometheus AspNetCore, GitHub](https://github.com/open-telemetry/opentelemetry-dotnet/tree/main/src/OpenTelemetry.Exporter.Prometheus.AspNetCore) (doc)
- [Prometheus documentation](https://prometheus.io/docs/) (doc)
- [Using Prometheus as an OpenTelemetry backend, prometheus.io](https://prometheus.io/docs/guides/opentelemetry/) (doc)
- [Grafana Tempo documentation](https://grafana.com/docs/tempo/latest/) (doc)
- [Grafana Loki documentation](https://grafana.com/docs/loki/latest/) (doc)
- [Ingesting logs to Loki using OpenTelemetry, Grafana](https://grafana.com/docs/loki/latest/send-data/otel/) (doc)
- [Provision Grafana, grafana.com](https://grafana.com/docs/grafana/latest/administration/provisioning/) (doc)
- [Enable OpenTelemetry in Application Insights, Microsoft Learn](https://learn.microsoft.com/en-us/azure/azure-monitor/app/opentelemetry-enable) (doc)
- [OpenTelemetry configuration for Azure Monitor, Microsoft Learn](https://learn.microsoft.com/en-us/azure/azure-monitor/app/opentelemetry-configuration) (doc)
- [Application Insights telemetry data model, Microsoft Learn](https://learn.microsoft.com/en-us/azure/azure-monitor/app/data-model-complete) (doc)
- [Application Insights Classic API 2.x deprecation, Microsoft Learn](https://learn.microsoft.com/en-us/azure/azure-monitor/app/asp-net-core) (doc)
- [Standalone Aspire Dashboard, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/aspire/fundamentals/dashboard/standalone) (doc)
