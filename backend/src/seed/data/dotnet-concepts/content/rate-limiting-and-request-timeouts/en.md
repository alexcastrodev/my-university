---
version: 1.3
updatedAt: 2026-12-24
---
## Objective

One client in a loop can take down the API for all the others. The solution is a limit: "3 requests every 10 seconds for each address", for example.

I put this limit in an application behind a proxy. Ana made 3 requests, and then Bia made 3:

| | Ana | Bia |
|---|---|---|
| Only the limit | 3 accepted | **3 refused** |
| With `UseForwardedHeaders` before | 3 accepted | 3 accepted |

Without it, the address of **everybody** is that of the proxy. They all share the same limit, and one blocks the others.

## Use Cases

- Protecting the login against password guessing.
- Preventing one client from using the API of everybody.
- Allowing only 2 heavy reports at the same time.
- Giving up on what takes too long.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1. You do not need any package.

### The limit per client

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

- **By whom to count**: by the user, if they are logged in, and by the address if not. That is why `UseRateLimiter` comes after the login.
- **Never count by a header that the client writes** without checking it. They exchange the value in each request and never reach the limit.
- **Behind a proxy**, say [who to trust](kestrel-iis-and-hosting-models), or anybody will invent an address.

### The default answer is the wrong one

Without configuring it, whoever goes over the limit receives **503**, which means "the server is down". The right one is **429**, "too many requests", as in the code above.

The `Retry-After` header says how many seconds to wait. After 3 seconds of a window of 10, .NET 11 answered 7, the right one. .NET 10 answered 10.

### The four types

| Type | The rule | Use it for |
|---|---|---|
| `FixedWindow` | N in each period | simple cases |
| `SlidingWindow` | N in the last period, always | when the turn matters |
| `TokenBucket` | an average, with short bursts | public APIs |
| `Concurrency` | N **at the same time** | heavy work |

What is "the turn"? With a limit of 100 every 2 seconds, I sent 100 at the end of one window and 100 at the beginning of the other:

| | Accepted in 0.4 s |
|---|---|
| `FixedWindow` | **200** |
| `SlidingWindow` | 100 |

### Heavy work

```csharp
o.AddConcurrencyLimiter("reports", c => { c.PermitLimit = 2; c.QueueLimit = 3; });
```

I sent 10 requests together: 2 entered, 3 waited in the queue, and 5 received 429. There were never more than 2 working at the same time.

### Giving up on what takes too long

```csharp
builder.Services.AddRequestTimeouts();
app.UseRequestTimeouts();

app.MapGet("/report", async (CancellationToken token) =>
{
    await Task.Delay(3000, token);
    return "done";
}).WithRequestTimeout(TimeSpan.FromSeconds(1));
```

The timeout only **asks** the code to stop. Whoever does not listen, continues:

| The code | Answer |
|---|---|
| Receives and passes the `CancellationToken` | 504 in 1 s |
| Ignores the `CancellationToken` | **200 in 3 s** |

So receive the `token` and pass it to everything: database, `HttpClient`, files. With the debugger on, the timeout does not work, on purpose.

## Trade-offs

- **The count is in the memory of each server.** With 3 servers, the limit becomes 3 times bigger. For an exact number, use the proxy or Redis.
- **Many people can have the same address**, such as a whole company. By user is fairer.
- **It does not stop a large attack.** The requests still arrive at your server. For this there are the CDN and the firewall.
- **A limit that is too low annoys who pays you.** Measure the normal use before choosing the number.

## Documentation Links

- [Rate limiting middleware in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit?view=aspnetcore-10.0) (doc)
- [Request timeouts middleware in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/timeouts?view=aspnetcore-10.0) (doc)
- [Rate limit an HTTP handler in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/http-ratelimiter) (doc)
- [Configure ASP.NET Core to work with proxy servers and load balancers, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/proxy-load-balancer?view=aspnetcore-10.0) (doc)
- [Announcing Rate Limiting for .NET, .NET Blog](https://devblogs.microsoft.com/dotnet/announcing-rate-limiting-for-dotnet/) (doc)
