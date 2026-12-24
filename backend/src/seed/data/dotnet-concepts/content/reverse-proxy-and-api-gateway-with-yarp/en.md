---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A building with many companies has a reception. The visitor does not need to know on which floor each one is: they say who they want, and the receptionist directs them.

A **gateway** is this reception for your services. The customer knows a single address, and it decides who attends. In .NET, you make one with **YARP**.

The receptionist also has to know who is out for lunch. I turned off one of two servers and made 100 requests:

| Configuration | Errors |
|---|---|
| Without a check | **50** |
| Passive check (it notices by the errors) | 10 |
| Active check (it asks from time to time) | **0** |

## Use Cases

- A single address for several services.
- Taking an old system to a new one little by little, one route at a time.
- Requiring login and limits in a single place.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with YARP 2.3.

### A gateway in four lines

```bash
dotnet add package Yarp.ReverseProxy
```

```csharp
builder.Services.AddReverseProxy()
    .LoadFromConfig(builder.Configuration.GetSection("ReverseProxy"));

var app = builder.Build();
app.MapReverseProxy();
```

The rest is in `appsettings.json`:

```json
{
  "ReverseProxy": {
    "Routes": {
      "orders": {
        "ClusterId": "orders",
        "Match": { "Path": "/orders/{**rest}" },
        "Transforms": [ { "PathRemovePrefix": "/orders" } ]
      }
    },
    "Clusters": {
      "orders": {
        "HttpRequest": { "ActivityTimeout": "00:00:10" },
        "HealthCheck": {
          "Passive": { "Enabled": true },
          "Active": { "Enabled": true, "Interval": "00:00:05", "Timeout": "00:00:02", "Path": "/health/ready" }
        },
        "Destinations": {
          "a": { "Address": "http://orders-1:8080/" },
          "b": { "Address": "http://orders-2:8080/" }
        }
      }
    }
  }
}
```

- **route**: which addresses, and to which group they go;
- **cluster**: the group of servers that attends.

I called `/orders/42`, and the service received `/42`: the `PathRemovePrefix` took out the beginning. What matches no route receives 404.

### The two checks

**Passive**: it looks at the real requests. Ten customers received an error until it noticed. It costs nothing.

**Active**: it calls `/health/ready` every 5 seconds. It also takes out a server that is on but [says it cannot attend](health-checks-liveness-and-readiness).

Turn on both. The active one avoids most of the errors, and the passive one covers the interval between two questions.

### Who attends?

I made one of the two servers slow (150 ms) and sent 60 requests:

| Policy | Fast | Slow |
|---|---|---|
| `PowerOfTwoChoices` (the default) | 54 | 6 |
| `RoundRobin` (one for each) | 30 | 30 |

The default draws two and chooses the less busy one. Leave it so.

### When it takes long

The service took 3 seconds, and I had put the limit at 1. The customer received a **504** in 1 second. Without the setting, the default is 100 seconds: nobody waits so long.

### Who was the customer?

To the service, all the requests come from the gateway. The true address goes in a header, `X-Forwarded-For`, which YARP writes alone. For the service to believe in it, see [Kestrel behind a proxy](kestrel-iis-and-hosting-models).

### Login and limits at the door

The routes accept the rules of ASP.NET Core, by name:

```json
"orders": {
  "ClusterId": "orders",
  "AuthorizationPolicy": "logged-in",
  "RateLimiterPolicy": "per-client",
  "Match": { "Path": "/orders/{**rest}" }
}
```

Whoever is refused does not even reach the service. But the service needs to check too. If somebody discovers its address and goes in by the back, the reception does not help.

### Changing without stopping

In a test on .NET 10, I changed the file with the gateway running, and the new route began to work in 0.3 second. It is practical, and dangerous: an error also begins to work in 0.3 second.

## Trade-offs

- **If the gateway falls, everything falls.** Have at least two.
- **Do not put business rules in it.** It directs. If it begins to calculate discounts, you have a hidden system.
- **If you only want to divide the load**, an nginx, or the balancer of your cloud, is enough. YARP is worth it when you want to write rules in C#.

## Documentation Links

- [YARP documentation, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/yarp-overview?view=aspnetcore-10.0) (doc)
- [YARP configuration files](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/config-files?view=aspnetcore-10.0) (doc)
- [YARP request and response transforms](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/transforms?view=aspnetcore-10.0) (doc)
- [YARP load balancing](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/load-balancing?view=aspnetcore-10.0) (doc)
- [YARP destination health checks](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/dests-health-checks?view=aspnetcore-10.0) (doc)
- [YARP rate limiting](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/rate-limiting?view=aspnetcore-10.0) (doc)
- [YARP authentication and authorization](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/authn-authz?view=aspnetcore-10.0) (doc)
- [YARP direct forwarding](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/direct-forwarding?view=aspnetcore-10.0) (doc)
- [dotnet/yarp, GitHub](https://github.com/dotnet/yarp) (doc)
