---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In production, a platform such as Kubernetes calls your application all the time to ask two things:

- **Are you alive?** (*liveness*) If not, it **restarts** you.
- **Can you attend?** (*readiness*) If not, it **stops sending customers**, and waits.

Think of a person at a counter. If they fainted, call a doctor. If they are only without the system, ask the customers to go to another counter. Nobody calls a doctor because the system went down.

I turned off the stock service, on which a shop depends:

| Address | Answer |
|---|---|
| `/` | 200 |
| `/health/live` | 200 |
| `/health/ready` | **503** |

It is right this way. If the stock check were in *liveness*, all the copies would be restarted together, and the stock would continue down.

## Use Cases

- Publishing a new version without sending customers to a copy that is still starting.
- Taking out of service a copy that lost the database.
- Restarting a copy that froze.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1. You need no package.

### The check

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

### The two addresses

```csharp
builder.Services.AddHttpClient();
builder.Services.AddHealthChecks()
    .AddCheck<StockCheck>("stock", tags: ["ready"], timeout: TimeSpan.FromSeconds(2));

var app = builder.Build();

app.MapHealthChecks("/health/live", new HealthCheckOptions { Predicate = _ => false });
app.MapHealthChecks("/health/ready", new HealthCheckOptions { Predicate = c => c.Tags.Contains("ready") });
```

`Predicate = _ => false` means "run no check". It seems strange, but it is what we want: if the application managed to answer, it is alive.

In Kubernetes:

```yaml
livenessProbe:
  httpGet: { path: /health/live, port: 8080 }
readinessProbe:
  httpGet: { path: /health/ready, port: 8080 }
```

### What goes where

| Dependency | Liveness | Readiness |
|---|---|---|
| Database without which nothing works | no | yes |
| Cache, e-mail, recommendations | no | no: the site works without them |
| Another service of yours | no | only if everything depends on it |

If in doubt, leave it out. A dependency in *readiness* that goes down takes **all** the copies out of the air, and the customer sees an error for everything.

### Always give a limit

I made a check that never ends:

| Check | What happened |
|---|---|
| Without `timeout` | no answer. I gave up after 8 seconds |
| With `timeout` of 2 s | 503 in 2 seconds |
| With `timeout` of 2 s, but ignoring the `ct` | **200**, after 4 seconds |

The last one is the surprise: .NET **asks** the check to stop, by the `CancellationToken`. If you do not pass it on, the limit is worth nothing.

### Three answers

`Healthy`, `Unhealthy` and one in the middle, `Degraded`, "slow, but working". Careful: `Degraded` answers **200**. To the platform, it is equal to well.

### Each question costs

I made 100 calls to `/health/ready`, and the stock received 100 calls. Nothing is kept. With 10 copies, asked every 5 seconds, there are 120 per minute. Make a light check: "are you there?", and not a report.

### For the database

```csharp
builder.Services.AddHealthChecks().AddDbContextCheck<AppDbContext>(tags: ["ready"]);
```

It is in the package `Microsoft.Extensions.Diagnostics.HealthChecks.EntityFrameworkCore`. It only sees whether it can connect. It does not know whether the tables are right.

## Trade-offs

- **Do not show details to everybody.** The names of servers and the error messages help an attacker. To the outside, only the word is enough.
- **It is not monitoring.** It answers "now", and does not tell you about last night. For this, use [metrics](opentelemetry-logs-metrics-and-traces).
- **Restarting hides problems.** If a copy is restarted every day, discover why.

## Documentation Links

- [Health checks in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/health-checks?view=aspnetcore-10.0) (doc)
- [Health probes in Azure Container Apps, Microsoft Learn](https://learn.microsoft.com/en-us/azure/container-apps/health-probes) (doc)
- [.NET on Azure Container Apps overview, Microsoft Learn](https://learn.microsoft.com/en-us/azure/container-apps/dotnet-overview) (doc)
- [Health monitoring, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/architecture/microservices/implement-resilient-applications/monitor-app-health) (doc)
