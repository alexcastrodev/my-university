---
version: 1.1
updatedAt: 2026-12-24
title: "Backends de observabilidade: Prometheus, Grafana, Tempo e Application Insights"
summary: "Para economizar, guardei 10% dos traces, e perdi 45 dos 50 erros. Para onde vão os dados do OpenTelemetry, como fazer perguntas a eles, e como guardar menos sem perder o que importa."
---
## Objective

O [OpenTelemetry](opentelemetry-logs-metrics-and-traces) coleta dados da sua aplicação. Mas quem os guarda, desenha os gráficos e acorda você quando há um problema?

Esta lição mostra o conjunto gratuito mais usado, e um serviço do Azure. E uma decisão que todo mundo precisa tomar, porque guardar tudo é caro. Fiz 1.000 requisições, com 50 erros, e guardei os traces de três jeitos:

| Jeito | Traces guardados | Erros guardados |
|---|---|---|
| Tudo | 1.000 | 50 |
| 10%, por sorteio no começo | 81 | **5** |
| Erros, lentas e 10% do resto | 220 | **50** |

O terceiro guarda pouco, e exatamente o que você vai procurar.

## Use Cases

- Escolher para onde mandar os dados de uma aplicação nova.
- Ir de um ponto no gráfico até o log daquela requisição.
- Diminuir a conta do monitoramento.

## Deep Dive

Rodei este laboratório no .NET 10, com todos os servidores em contêineres. Não rodei o Application Insights.

### Quem é quem

| Peça | Guarda | Pense nela como |
|---|---|---|
| **Prometheus** | métricas | o termômetro |
| **Tempo** | traces | o mapa do caminho |
| **Loki** | logs | o diário |
| **Grafana** | nada: mostra os outros três | a janela |
| **Collector** | nada: recebe e distribui | o carteiro |

### Por que um carteiro?

A aplicação manda tudo para um endereço só, o Collector. Se amanhã você troca o Tempo por outro, muda o Collector, e não vinte aplicações:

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

### Três perguntas para começar

No Prometheus, você pergunta com uma linguagem própria, a PromQL. Quantas requisições por segundo, por rota?

```promql
sum by (http_route) (rate(http_server_request_duration_seconds_count[5m]))
```

Que parte delas dá erro?

```promql
sum(rate(http_server_request_duration_seconds_count{http_response_status_code=~"5.."}[5m]))
  / sum(rate(http_server_request_duration_seconds_count[5m]))
```

Em quanto tempo 95% terminam?

```promql
histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket[5m])))
```

A última é uma estimativa. O Prometheus guarda intervalos, como "entre 0,25 e 0,5 segundo". No meu teste, ele respondeu 0,375, que é só o meio do intervalo.

### Do gráfico até a causa

No Grafana, você pode ligar os três. Segui uma requisição lenta:

1. **métrica**: o tempo subiu, e um dos pontos era 0,301 s;
2. **trace** desse ponto: 300,8 ms estavam no serviço de estoque;
3. **log** do mesmo trace: a linha exata.

O que junta tudo é o número do trace. Para o ponto do gráfico tê-lo (isso se chama *exemplar*), ligue nos dois:

```bash
OTEL_METRICS_EXEMPLAR_FILTER=trace_based dotnet Shop.dll
prometheus --enable-feature=exemplar-storage --web.enable-otlp-receiver
```

### Guardando só o que importa

O sorteio no começo ainda não sabe se vai haver um erro. O Collector pode esperar a requisição terminar, e então decidir:

```yaml
processors:
  tail_sampling:
    decision_wait: 5s
    policies:
      - { name: errors, type: status_code, status_code: { status_codes: [ERROR] } }
      - { name: slow, type: latency, latency: { threshold_ms: 200 } }
      - { name: sample, type: probabilistic, probabilistic: { sampling_percentage: 10 } }
```

Isso se chama *tail sampling*. O preço: ele guarda tudo na memória durante a espera, e todos os pedaços do mesmo trace precisam ir para o mesmo Collector. Com um só, não há nada a fazer.

### Application Insights

É o serviço do Azure que faz tudo junto, sem servidores seus:

```csharp
builder.UseMicrosoftOpenTelemetry(o => o.Exporters = ExportTarget.AzureMonitor);
```

O pacote é o `Microsoft.OpenTelemetry`, e o endereço vai na variável `APPLICATIONINSIGHTS_CONNECTION_STRING`. Você paga pelo volume. Se você usa o SDK antigo, `Microsoft.ApplicationInsights` 2.x, planeje a troca: ele se aposenta em 31 de março de 2027.

| | Conjunto gratuito | Application Insights |
|---|---|---|
| Quem cuida | você | a Microsoft |
| Você paga por | as máquinas e o seu tempo | os dados enviados |
| Bom para | times com alguém de infraestrutura | quem já está no Azure |

Como o código usa o OpenTelemetry, trocar depois é simples.

## Trade-offs

- **São mais cinco programas para cuidar.** Para um time pequeno, um serviço pago pode sair mais barato que o seu tempo.
- **O monitoramento não pode cair junto com o que ele monitora.** Deixe-o em outra máquina.
- **Um alerta que ninguém atende é pior que nenhum.** Comece com dois: muitos erros, e muito lento.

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
