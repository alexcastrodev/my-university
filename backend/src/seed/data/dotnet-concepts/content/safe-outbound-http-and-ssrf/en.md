---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A webhook, an image imported by URL, a link preview: in all of them the server makes a request to an address chosen by a user. The server sits inside the network and reaches databases, admin panels and the cloud metadata service. Making it call what it should not is **SSRF** (Server-Side Request Forgery).

Checking the text of the URL does not solve it, because what matters is the IP of the connection. In .NET, the right place for the check is the `ConnectCallback` of `SocketsHttpHandler`, which runs at the moment of connecting. This concept shows what each defense lets through and builds a safe client. The outputs come from .NET 11.

Test only on systems that are yours or that you are authorized to test.

## Use Cases

- **Webhooks**, in which the client registers the destination.
- **Importing by URL**: images, documents, feeds.
- **Link previews and PDF generation** from HTML.
- **Any `HttpClient`** whose address comes, even partly, from user data.

## Deep Dive

### The problem

```csharp
app.MapGet("/preview", (string url, HttpClient http) => http.GetStringAsync(url));
```

With `url=http://127.0.0.1:8080/secret`, it returned the content of an internal endpoint. In the cloud, the classic target is `http://169.254.169.254/`, which can hand over credentials.

### Defense 1: comparing the name

Refusing `Uri.Host` equal to `localhost` or `127.0.0.1`:

| URL | `Uri.Host` | List | Result |
|---|---|---|---|
| `http://2130706433:8080/...` | `127.0.0.1` | refused | |
| `http://0x7f000001:8080/...` | `127.0.0.1` | refused | |
| `http://[::1]:8080/...` | `[::1]` | passed | **secret returned** |
| `http://[::ffff:127.0.0.1]:8080/...` | `[::ffff:127.0.0.1]` | passed | **secret returned** |
| `http://evil.example:8080/...` | `evil.example` | passed | **secret returned** |

The `Uri` class normalizes an IPv4 address written as a number, so two tricks that work in other languages fail here. IPv6 gets through, and so does an ordinary domain whose DNS record points to `127.0.0.1`. Anyone who owns a domain can create that record.

### Defense 2: resolving and checking before

Calling `Dns.GetHostAddressesAsync` and then `GetAsync` closes the previous cases and leaves two holes:

- **Redirection.** `HttpClient` follows redirects by default. A public server answered `302` to `http://127.0.0.1:8080/secret`, and the secret was returned.
- **DNS rebinding.** The name is resolved twice, once by you and once by the client. A malicious DNS server can answer with a public IP first and an internal one afterwards.

In both, what was checked is not what was used.

### Defense 3: checking when connecting

`ConnectCallback` replaces the opening of the connection. You resolve the name once, check, and connect to **those** addresses:

```csharp
public static class SafeHttp
{
    private static readonly IPNetwork[] Blocked =
    [
        .. new[]
        {
            "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
            "172.16.0.0/12", "192.0.0.0/24", "192.168.0.0/16", "198.18.0.0/15",
            "224.0.0.0/4", "240.0.0.0/4",
            "::/128", "::1/128", "64:ff9b::/96", "fc00::/7", "fe80::/10", "ff00::/8",
        }.Select(n => IPNetwork.Parse(n)),
    ];

    public static bool IsPublic(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        return !Blocked.Any(n => n.Contains(ip));
    }

    public static SocketsHttpHandler CreateHandler() => new()
    {
        AllowAutoRedirect = false,
        UseProxy = false,
        ConnectTimeout = TimeSpan.FromSeconds(2),
        ConnectCallback = async (context, ct) =>
        {
            var host = context.DnsEndPoint.Host;
            var addresses = await Dns.GetHostAddressesAsync(host, ct);
            if (addresses.Length == 0 || !addresses.All(IsPublic))
                throw new HttpRequestException($"Blocked address: {host}");

            var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
            try
            {
                await socket.ConnectAsync(addresses, context.DnsEndPoint.Port, ct);
                return new NetworkStream(socket, ownsSocket: true);
            }
            catch
            {
                socket.Dispose();
                throw;
            }
        },
    };
}
```

```csharp
builder.Services.AddHttpClient("untrusted", c => c.Timeout = TimeSpan.FromSeconds(5))
    .ConfigurePrimaryHttpMessageHandler(SafeHttp.CreateHandler);
```

All the URLs in the table, plus `169.254.169.254` and `10.0.0.5`, gave:

```
HttpRequestException: Blocked address: evil.example
```

With redirects turned on, the filter also blocked the second step, because each new connection goes through the callback. TLS continues to work: the callback delivers the TCP connection, and the handler does the TLS handshake on top of it with the original name.

Two details that are easy to miss:

- **`MapToIPv4`.** Without it, `::ffff:127.0.0.1` is an IPv6 address that is in none of the IPv4 ranges.
- **`UseProxy = false`.** With a proxy, the callback receives the address of the proxy, and it is the proxy that connects to the destination. In that case, the rule has to be on the proxy.

### When you know the destinations

If the possible destinations are known, do not accept a URL. Accept an identifier and look up the address in your configuration. There is nothing to get around.

## Trade-offs

- **A separate client for untrusted URLs.** The filter would also block your internal services. Use a named client only for the addresses that come from users.
- **The list of ranges is yours to maintain.** .NET does not have a ready method for "public address". Compare with the IANA registries of special addresses, and cover it with tests.
- **Application and network.** The callback covers this client. A cloud SDK or a browser that generates PDFs opens its own connections. An egress rule in the network covers everything. Use both.
- **Do not give back the error in full.** The difference between "refused" and "timeout" lets someone map the internal network. Answer with a generic message and log the detail.
- **Limit size and time too.** An address that sends an endless body is another attack. Use `Timeout` and `MaxResponseContentBufferSize`.

## Documentation Links

- [Uses and Abuses of Server-Side Requests, Pellegrino et al., RAID 2016](https://doi.org/10.1007/978-3-319-45719-2_18) (paper)
- [SocketsHttpHandler.ConnectCallback, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.socketshttphandler.connectcallback) (doc)
- [IPNetwork, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.ipnetwork) (doc)
- [SSRF Prevention Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) (doc)
