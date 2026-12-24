---
version: 1.3
updatedAt: 2026-12-24
title: "Rate limiting e timeouts de requisição"
summary: "Um cliente usou demais, e outro, que não tinha feito nada, foi bloqueado. Como limitar requisições no ASP.NET Core, por quem contá-las, e por que o timeout nem sempre corta."
---
## Objective

Um cliente em um laço consegue derrubar a API para todos os outros. A solução é um limite: "3 requisições a cada 10 segundos por endereço", por exemplo.

Pus esse limite em uma aplicação atrás de um proxy. A Ana fez 3 requisições, e depois a Bia fez 3:

| | Ana | Bia |
|---|---|---|
| Só o limite | 3 aceitas | **3 recusadas** |
| Com `UseForwardedHeaders` antes | 3 aceitas | 3 aceitas |

Sem ele, o endereço de **todo mundo** é o do proxy. Todos dividem o mesmo limite, e um bloqueia os outros.

## Use Cases

- Proteger o login contra quem tenta adivinhar senhas.
- Impedir que um cliente use a API de todos.
- Permitir só 2 relatórios pesados ao mesmo tempo.
- Desistir do que demora demais.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1. Você não precisa de nenhum pacote.

### O limite por cliente

```csharp
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy("per-client", context => RateLimitPartition.GetFixedWindowLimiter(
        context.User.Identity?.Name ?? context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 3, Window = TimeSpan.FromSeconds(10) }));

    o.OnRejected = (context, _) =>
    {
        if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var wait))
            context.HttpContext.Response.Headers.RetryAfter = ((int)Math.Ceiling(wait.TotalSeconds)).ToString();
        return ValueTask.CompletedTask;
    };
});
```

```csharp
app.UseForwardedHeaders();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapGet("/products", () => "ok").RequireRateLimiting("per-client");
```

- **Por quem contar**: pelo usuário, se ele está logado, e pelo endereço se não. Por isso o `UseRateLimiter` vem depois do login.
- **Nunca conte por um cabeçalho que o cliente escreve** sem conferi-lo. Ele troca o valor em cada requisição e nunca chega ao limite.
- **Atrás de um proxy**, diga [em quem confiar](kestrel-iis-and-hosting-models), ou qualquer um vai inventar um endereço.

### A resposta padrão é a errada

Sem configurar, quem passa do limite recebe **503**, que quer dizer "o servidor caiu". A certa é a **429**, "requisições demais", como no código acima.

O cabeçalho `Retry-After` diz quantos segundos esperar. Depois de 3 segundos de uma janela de 10, o .NET 11 respondeu 7, o certo. O .NET 10 respondeu 10.

### Os quatro tipos

| Tipo | A regra | Use para |
|---|---|---|
| `FixedWindow` | N em cada período | casos simples |
| `SlidingWindow` | N no último período, sempre | quando a virada importa |
| `TokenBucket` | uma média, com rajadas curtas | APIs públicas |
| `Concurrency` | N **ao mesmo tempo** | trabalho pesado |

O que é "a virada"? Com um limite de 100 a cada 2 segundos, mandei 100 no fim de uma janela e 100 no começo da outra:

| | Aceitas em 0,4 s |
|---|---|
| `FixedWindow` | **200** |
| `SlidingWindow` | 100 |

### Trabalho pesado

```csharp
o.AddConcurrencyLimiter("reports", c => { c.PermitLimit = 2; c.QueueLimit = 3; });
```

Mandei 10 requisições juntas: 2 entraram, 3 esperaram na fila, e 5 receberam 429. Nunca houve mais de 2 trabalhando ao mesmo tempo.

### Desistindo do que demora

```csharp
builder.Services.AddRequestTimeouts();
app.UseRequestTimeouts();

app.MapGet("/report", async (CancellationToken token) =>
{
    await Task.Delay(3000, token);
    return "done";
}).WithRequestTimeout(TimeSpan.FromSeconds(1));
```

O timeout só **pede** ao código que pare. Quem não escuta, continua:

| O código | Resposta |
|---|---|
| Recebe e repassa o `CancellationToken` | 504 em 1 s |
| Ignora o `CancellationToken` | **200 em 3 s** |

Então receba o `token` e passe-o para tudo: banco, `HttpClient`, arquivos. Com o depurador ligado, o timeout não funciona, de propósito.

## Trade-offs

- **A contagem fica na memória de cada servidor.** Com 3 servidores, o limite fica 3 vezes maior. Para um número exato, use o proxy ou o Redis.
- **Muita gente pode ter o mesmo endereço**, como uma empresa inteira. Por usuário é mais justo.
- **Não segura um ataque grande.** As requisições ainda chegam ao seu servidor. Para isso existem a CDN e o firewall.
- **Um limite baixo demais irrita quem paga você.** Meça o uso normal antes de escolher o número.

## Documentation Links

- [Rate limiting middleware in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit?view=aspnetcore-10.0) (doc)
- [Request timeouts middleware in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/timeouts?view=aspnetcore-10.0) (doc)
- [Rate limit an HTTP handler in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/http-ratelimiter) (doc)
- [Configure ASP.NET Core to work with proxy servers and load balancers, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/proxy-load-balancer?view=aspnetcore-10.0) (doc)
- [Announcing Rate Limiting for .NET, .NET Blog](https://devblogs.microsoft.com/dotnet/announcing-rate-limiting-for-dotnet/) (doc)
