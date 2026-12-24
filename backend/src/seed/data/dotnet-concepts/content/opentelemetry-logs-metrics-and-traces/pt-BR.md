---
version: 1.3
updatedAt: 2026-12-24
title: "OpenTelemetry: logs, métricas e traces"
summary: "A requisição levou 800 ms, e o desenho mostrou que 711 deles estavam em outro serviço. Como ver por dentro de um sistema com logs, métricas e traces, com o padrão que todas as ferramentas entendem."
---
## Objective

"A página de pedidos está lenta." Onde? No seu código, no banco, no serviço de estoque?

Liguei o OpenTelemetry em dois serviços, e fiz uma requisição. Ele desenhou isto:

```text
GET /orders              810 ms   ████████████████████
  calculate price         54 ms   █
  GET (chama o estoque)  713 ms       ██████████████████
    GET /stock           711 ms       ██████████████████
```

A resposta está na tela: o problema é no **estoque**. Esse desenho é um *trace*, o caminho de uma requisição. O **OpenTelemetry** é o padrão comum para coletá-lo, e quase todas as ferramentas de monitoramento o entendem.

## Use Cases

- Descobrir qual serviço está lento.
- Receber um aviso quando os erros aumentam.
- Trocar de ferramenta de monitoramento sem mudar o código.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com o OpenTelemetry 1.22.

### Três sinais

| Sinal | Responde | Exemplo |
|---|---|---|
| **Métrica** | algo está errado? | 3% de erros nos últimos 5 minutos |
| **Trace** | onde? | no serviço de estoque |
| **Log** | por quê? | "sem conexão com o banco" |

Normalmente você os usa nesta ordem.

### Ligando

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
        .AddSource("Shop.Orders"))                // sem isto, os seus não aparecem
    .WithMetrics(m => m
        .AddAspNetCoreInstrumentation()
        .AddHttpClientInstrumentation()
        .AddMeter("Shop.Orders"))                 // o mesmo
    .WithLogging()
    .UseOtlpExporter();
```

Sem escrever mais nada, as rotas, as chamadas pelo `HttpClient` e os tempos já aparecem.

### Vendo no seu computador

O painel do Aspire é grátis e roda em um contêiner:

```bash
docker run --rm -p 18888:18888 -p 4317:18889 mcr.microsoft.com/dotnet/aspire-dashboard
```

O terminal mostra um link para entrar, com um código. Depois rode a aplicação com o endereço:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317 dotnet run
```

Em produção, só esse endereço muda.

### Como os dois serviços viram um desenho só?

Ao chamar o outro, o `HttpClient` manda junto um cabeçalho, o `traceparent`, com o número do trace. O outro continua o mesmo número. Você não faz nada, desde que os dois tenham o OpenTelemetry. Os [logs](ilogger-categories-levels-filtering-and-scopes) também recebem esse número.

### Os seus passos e contadores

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

O `?` é necessário: se ninguém está ouvindo, o `StartActivity` devolve `null`.

O erro mais comum é esquecer o `AddSource`. Fiz isso: a linha "calculate price" sumiu do desenho, sem erro nem aviso.

### O erro que custa dinheiro

Em uma métrica, cada valor diferente de uma etiqueta vira uma linha nova para guardar. Por país, são poucas. Pus o **número do usuário**, com 5.000 usuários:

| | |
|---|---|
| Linhas criadas | 2.001 |
| Usuários misturados em uma linha só, "os outros" | **3.000** |

O OpenTelemetry para em 2.000, para proteger a memória, e daí em diante você não sabe quem é quem. O número do usuário vai no trace ou no log, nunca na métrica.

### Não guardando tudo

Com muitas requisições, guarde só uma parte dos traces, por exemplo 10%:

```csharp
.SetSampler(new ParentBasedSampler(new TraceIdRatioBasedSampler(0.1)))
```

O `ParentBased` faz todos os serviços guardarem os mesmos. Do contrário, os desenhos teriam buracos. As métricas continuam contando tudo.

## Trade-offs

- **Um trace mostra onde, e nem sempre por quê.** Dentro de um bloco lento de código, você precisa de um [profiler](diagnosing-production-with-dotnet-trace-dump-and-gcdump).
- **A conta cresce com o volume.** Comece pelo que vem pronto, e adicione os seus só onde houve uma dúvida.
- **Cuidado com dados pessoais**: endereços e etiquetas vão para a ferramenta de monitoramento, e muita gente os vê.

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
