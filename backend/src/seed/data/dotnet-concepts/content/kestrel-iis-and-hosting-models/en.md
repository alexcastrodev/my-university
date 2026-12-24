---
version: 1.3
updatedAt: 2026-12-24
---
## Objective

An ASP.NET Core application already comes with its own web server, called **Kestrel**. In production, it is common to have another one in front, such as nginx: a **proxy**, which receives the HTTPS and passes the request on.

I simulated this, with a client that was already in HTTPS:

| Configuration | What the application thinks | Answer |
|---|---|---|
| Nothing special | `http`, coming from the IP of the proxy | **307: "go to HTTPS"**, forever |
| Knowing the proxy | `https`, coming from the IP of the client | 200 |

The client goes to HTTPS, the proxy passes it on in HTTP, the application sends it to HTTPS again... It is an endless loop.

This lesson shows how to correct it, and the limits that come ready.

## Use Cases

- Putting an application behind nginx, a load balancer or Kubernetes.
- Discovering why all the requests appear to come from the same IP.
- Accepting large files.

## Deep Dive

I ran everything on Linux, with .NET 10.0.16 and 11.0.1. The part about IIS comes from the documentation.

### Do I need a proxy?

| Situation | Use |
|---|---|
| Only one application, on the internal network | Kestrel alone |
| Many sites on the same port 443, or certificates that renew alone | A proxy in front |
| Kubernetes or cloud | There is already one in front of you |

Kestrel can stay directly on the Internet. The choice is about convenience.

### Telling who the proxy is

The proxy sends the truth in two headers: `X-Forwarded-For` (the IP) and `X-Forwarded-Proto` (the protocol). By default, the application ignores them. Turn it on:

```csharp
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.KnownProxies.Clear();
    o.KnownIPNetworks.Clear();
    o.KnownProxies.Add(IPAddress.Parse("10.0.0.5"));   // the IP of YOUR proxy
});

var app = builder.Build();
app.UseForwardedHeaders();                             // before everything
app.UseAuthentication();                               // these two, if there is a login
app.UseAuthorization();
```

Without the last two lines, ASP.NET Core adds the authentication alone, and puts it **before** the first. The login would then use the internal address, such as `http://127.0.0.1:5000`.

### Why the `Clear`?

Anybody can send these headers and invent an IP. This is why there is a list of who is trusted. I sent false headers:

| Configuration | From the machine itself | From outside |
|---|---|---|
| Default list | **Believed** | Ignored |
| `Add` of my proxy, without `Clear` | **Believed** | Only the proxy |
| `Clear` and `Add` | Ignored | Only the proxy |

The list already comes with the local machine inside, and `Add` does not take it out.

There is a shortcut: `ASPNETCORE_FORWARDEDHEADERS_ENABLED=true`. It believes in **everybody**. Use it only if nobody can reach the application without passing through the proxy, as is common in Kubernetes.

### Limits

The body of a request can have up to 30,000,000 bytes. I sent one byte more:

```text
HTTP/1.1 413 Payload Too Large
```

To change only one route, use `[RequestSizeLimit(100_000_000)]`. And remember that the proxy has its own limit: in nginx it is 1 MB. The **smallest** wins, and in this case your log shows nothing.

### HTTP/2 needs HTTPS

| Address | Protocol used |
|---|---|
| `http://...:5280` | HTTP/1.1. Forcing HTTP/2 failed |
| `https://...:5281` | HTTP/2 |

### With IIS, on Windows

There are two ways. In the default (*in-process*), your application runs **inside** IIS, and Kestrel is not used: what you wrote in `ConfigureKestrel` has no effect. In the other (*out-of-process*), IIS is a proxy, as nginx.

## Trade-offs

- **A proxy is one more thing to configure**, with its own limits and its own logs.
- **Trusting too much is a security flaw**: if you block by IP, a false IP passes through.
- **.NET 11 is stricter with old headers**, such as `Keep-Alive` in HTTP/2. According to the [documentation](https://learn.microsoft.com/en-us/aspnet/core/breaking-changes/11/kestrel-strict-protocol-compliance), it refuses the request. I did not test it.

## Documentation Links

- [Kestrel web server in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/kestrel) (doc)
- [Configure ASP.NET Core to work with proxy servers and load balancers, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/proxy-load-balancer) (doc)
- [In-process hosting with IIS and ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/iis/in-process-hosting) (doc)
- [What's new in ASP.NET Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
