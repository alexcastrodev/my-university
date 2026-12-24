---
version: 1.1
updatedAt: 2026-12-24
title: "Health checks: liveness e readiness"
summary: "O serviço de estoque caiu, e a plataforma reiniciou todas as cópias de uma loja que estava bem. A diferença entre: você está vivo? e você pode atender? E como responder cada uma no ASP.NET Core."
---
## Objective

Em produção, uma plataforma como o Kubernetes chama a sua aplicação o tempo todo para perguntar duas coisas:

- **Você está vivo?** (*liveness*) Se não, ela **reinicia** você.
- **Você pode atender?** (*readiness*) Se não, ela **para de mandar clientes**, e espera.

Pense em uma pessoa em um balcão. Se ela desmaiou, chame um médico. Se ela só está sem sistema, peça aos clientes que vão a outro balcão. Ninguém chama um médico porque o sistema caiu.

Desliguei o serviço de estoque, do qual uma loja depende:

| Endereço | Resposta |
|---|---|
| `/` | 200 |
| `/health/live` | 200 |
| `/health/ready` | **503** |

Assim está certo. Se a verificação do estoque estivesse na *liveness*, todas as cópias seriam reiniciadas juntas, e o estoque continuaria fora do ar.

## Use Cases

- Publicar uma versão nova sem mandar clientes a uma cópia que ainda está iniciando.
- Tirar de serviço uma cópia que perdeu o banco.
- Reiniciar uma cópia que travou.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1. Você não precisa de nenhum pacote.

### A verificação

```csharp
class StockCheck(IHttpClientFactory http) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        var response = await http.CreateClient().GetAsync("http://stock/ping", ct);
        return response.IsSuccessStatusCode
            ? HealthCheckResult.Healthy()
            : new HealthCheckResult(context.Registration.FailureStatus, "stock answered " + (int)response.StatusCode);
    }
}
```

### Os dois endereços

```csharp
builder.Services.AddHttpClient();
builder.Services.AddHealthChecks()
    .AddCheck<StockCheck>("stock", tags: ["ready"], timeout: TimeSpan.FromSeconds(2));

var app = builder.Build();

app.MapHealthChecks("/health/live", new HealthCheckOptions { Predicate = _ => false });
app.MapHealthChecks("/health/ready", new HealthCheckOptions { Predicate = c => c.Tags.Contains("ready") });
```

O `Predicate = _ => false` significa "não rode nenhuma verificação". Parece estranho, mas é o que queremos: se a aplicação conseguiu responder, ela está viva.

No Kubernetes:

```yaml
livenessProbe:
  httpGet: { path: /health/live, port: 8080 }
readinessProbe:
  httpGet: { path: /health/ready, port: 8080 }
```

### O que vai em cada uma

| Dependência | Liveness | Readiness |
|---|---|---|
| Banco sem o qual nada funciona | não | sim |
| Cache, e-mail, recomendações | não | não: o site funciona sem eles |
| Outro serviço seu | não | só se tudo depende dele |

Na dúvida, deixe de fora. Uma dependência na *readiness* que cai tira **todas** as cópias do ar, e o cliente vê erro em tudo.

### Dê sempre um limite

Fiz uma verificação que nunca termina:

| Verificação | O que aconteceu |
|---|---|
| Sem `timeout` | nenhuma resposta. Desisti depois de 8 segundos |
| Com `timeout` de 2 s | 503 em 2 segundos |
| Com `timeout` de 2 s, mas ignorando o `ct` | **200**, depois de 4 segundos |

A última é a surpresa: o .NET **pede** para a verificação parar, pelo `CancellationToken`. Se você não o repassa, o limite não vale nada.

### Três respostas

`Healthy`, `Unhealthy` e uma no meio, `Degraded`, "lento, mas funcionando". Cuidado: `Degraded` responde **200**. Para a plataforma, é igual a bem.

### Cada pergunta custa

Fiz 100 chamadas a `/health/ready`, e o estoque recebeu 100 chamadas. Nada fica guardado. Com 10 cópias, perguntadas a cada 5 segundos, são 120 por minuto. Faça uma verificação leve: "você está aí?", e não um relatório.

### Para o banco

```csharp
builder.Services.AddHealthChecks().AddDbContextCheck<AppDbContext>(tags: ["ready"]);
```

Ela fica no pacote `Microsoft.Extensions.Diagnostics.HealthChecks.EntityFrameworkCore`. Só vê se consegue conectar. Não sabe se as tabelas estão certas.

## Trade-offs

- **Não mostre detalhes a todo mundo.** Os nomes dos servidores e as mensagens de erro ajudam um atacante. Para fora, só a palavra basta.
- **Não é monitoramento.** Ela responde "agora", e não conta sobre a noite passada. Para isso, use [métricas](opentelemetry-logs-metrics-and-traces).
- **Reiniciar esconde problemas.** Se uma cópia é reiniciada todo dia, descubra por quê.

## Documentation Links

- [Health checks in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/health-checks?view=aspnetcore-10.0) (doc)
- [Health probes in Azure Container Apps, Microsoft Learn](https://learn.microsoft.com/en-us/azure/container-apps/health-probes) (doc)
- [.NET on Azure Container Apps overview, Microsoft Learn](https://learn.microsoft.com/en-us/azure/container-apps/dotnet-overview) (doc)
- [Health monitoring, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/architecture/microservices/implement-resilient-applications/monitor-app-health) (doc)
