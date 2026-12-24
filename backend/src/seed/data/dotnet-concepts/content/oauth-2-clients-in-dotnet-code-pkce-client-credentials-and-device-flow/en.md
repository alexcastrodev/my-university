---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Your service needs to call an API that asks for a token. It asks the login server for one, and uses it. Simple, until 50 requests arrive together:

| | Tokens asked for |
|---|---|
| Each one asks for its own | **50** |
| With a lock and a cache | **1** |

Nothing fails in the first case. But, each time the token expires, you attack your own login server.

In other lessons, your application **receives** tokens. In this one, it is the client: it goes after them.

## Use Cases

- A service that calls another, without any user.
- A command-line tool, where the person logs in.
- A program on a server without a browser.

## Deep Dive

I ran the code for services on .NET 10.0.16 and 11.0.1, with a test server. The numbers of the other two flows are from a real Keycloak.

### Which flow to use

| Situation | Flow |
|---|---|
| Service to service | *Client credentials* |
| Program with a person and a browser | *Authorization code* with PKCE |
| Program without a browser | *Device flow* |
| Web site with a login | [OpenID Connect](openid-connect-entra-id-and-bff) |

### Service to service

This class keeps the token, and lets only one ask at a time:

```csharp
public record TokenResponse([property: JsonPropertyName("access_token")] string AccessToken, [property: JsonPropertyName("expires_in")] int ExpiresIn);

public class TokenProvider(IHttpClientFactory factory)
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private string? _token;
    private DateTimeOffset _expires;

    public async Task<string> GetAsync(string? rejected, CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            if (_token is not null && _token != rejected && DateTimeOffset.UtcNow < _expires) return _token;

            var response = await factory.CreateClient("token").PostAsync("/token", new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "client_credentials",
                ["client_id"] = "worker",
                ["client_secret"] = "from-configuration",
                ["scope"] = "orders.read"
            }), ct);
            response.EnsureSuccessStatusCode();
            var data = (await response.Content.ReadFromJsonAsync<TokenResponse>(ct))!;

            _expires = DateTimeOffset.UtcNow.AddSeconds(data.ExpiresIn - 30);
            return _token = data.AccessToken;
        }
        finally { _gate.Release(); }
    }
}
```

The `- 30` renews before the end, so that the token does not expire on the way.

And this one puts the token in all the calls:

```csharp
public class BearerHandler(TokenProvider tokens) : DelegatingHandler
{
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var token = await tokens.GetAsync(null, ct);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var response = await base.SendAsync(request, ct);

        if (response.StatusCode != HttpStatusCode.Unauthorized || request.Content is not null) return response;

        response.Dispose();
        var retry = new HttpRequestMessage(request.Method, request.RequestUri);
        retry.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await tokens.GetAsync(token, ct));
        return await base.SendAsync(retry, ct);
    }
}
```

```csharp
builder.Services.AddHttpClient("token", c => c.BaseAddress = new Uri("https://login.example.com"));
builder.Services.AddSingleton<TokenProvider>();
builder.Services.AddTransient<BearerHandler>();
builder.Services.AddHttpClient("orders", c => c.BaseAddress = new Uri("https://orders.example.com"))
    .AddHttpMessageHandler<BearerHandler>();
```

Keep the secret in a [vault](secrets-and-managed-identities-key-vault-and-workload-identity), and not in the code.

### If the API refuses the token

It may have been cancelled before the deadline. The handler asks for a new one and tries **only once more**:

```text
Token cancelled        API saw 401, 200     final result 200
API refuses all        API saw 401, 401     final result 401
```

Never do this in a loop. If the problem is another, you would ask for tokens without stopping.

For simplicity, this example does not repeat requests with a body.

### A person at the terminal

You know it from `gh auth login`: the program opens the browser, the person enters there, and the answer comes back to a small server on `http://127.0.0.1:<port>`. There is no secret in the program, because anybody could extract it. The protection is PKCE.

Do not write this by hand. For Entra, the **MSAL** library does everything:

```csharp
var app = PublicClientApplicationBuilder.Create("client-id")
    .WithRedirectUri("http://localhost").Build();
var result = await app.AcquireTokenInteractive(["orders.read"]).ExecuteAsync();
```

### Without a browser

The program shows a code, and the person types it on their cell phone:

```text
Open https://login.example.com/device and type WDJB-MJHT
```

Meanwhile, the program asks every 5 seconds: "already?". If it asks more quickly, it receives `slow_down`, and needs to wait 5 seconds more.

Careful: it is a favorite of scams. Somebody sends **their** code to you, and you approve the login of the criminal. Turn it on only for programs that need it.

### The renewal token

With a user, there is also the *refresh token*, which asks for new tokens without a password. In many servers it can be used **only once**:

```text
renew                          new token, and new refresh token
use the old one again          refused
use the newest                 refused too
```

The server understood that somebody had stolen it, and ended the session. So, renew in only one place at a time, and keep the new one immediately.

Keep it as a password: in the vault of the system, and never in a common file.

### Ready libraries

- **MSAL**: the choice for Entra. But 50 simultaneous first calls made 50 requests: ask for a token when starting.
- **Duende.AccessTokenManagement**: any server, free, and made only 1.

## Trade-offs

- **The lock makes everybody wait for one.** It is some milliseconds per hour.
- **A shared secret leaks.** Many servers accept a certificate or a signed key in its place, and in the cloud a [managed identity](secrets-and-managed-identities-key-vault-and-workload-identity) does not need any secret.
- **Do not read the token inside the client**: its content is for the API. Use the `expires_in` of the answer.

## Documentation Links

- [Microsoft Authentication Library for .NET, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msal/dotnet/) (doc)
- [Client credential flows in MSAL.NET, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msal/dotnet/acquiring-tokens/web-apps-apis/client-credential-flows) (doc)
- [Acquire tokens interactively with MSAL.NET, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msal/dotnet/acquiring-tokens/desktop-mobile/acquiring-tokens-interactively) (doc)
- [Device code flow in MSAL.NET, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msal/dotnet/acquiring-tokens/desktop-mobile/device-code-flow) (doc)
- [Token cache serialization in MSAL.NET, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msal/dotnet/how-to/token-cache-serialization) (doc)
- [Access tokens in the Microsoft identity platform, Microsoft Learn](https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens) (doc)
- [Scopes and the .default scope, Microsoft Learn](https://learn.microsoft.com/en-us/entra/identity-platform/scopes-oidc) (doc)
- [Make HTTP requests using IHttpClientFactory in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/http-requests) (doc)
- [Build resilient HTTP apps, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/resilience/http-resilience) (doc)
- [Access Token Management, Duende documentation](https://docs.duendesoftware.com/accesstokenmanagement/) (doc)
- [IdentityServer Community Edition, Duende](https://duendesoftware.com/products/communityedition) (doc)
- [RFC 8252, OAuth 2.0 for Native Apps, IETF](https://datatracker.ietf.org/doc/html/rfc8252) (doc)
- [RFC 8628, OAuth 2.0 Device Authorization Grant, IETF](https://datatracker.ietf.org/doc/html/rfc8628) (doc)
- [RFC 7636, Proof Key for Code Exchange, IETF](https://datatracker.ietf.org/doc/html/rfc7636) (doc)
- [RFC 7523, JWT Profile for Client Authentication, IETF](https://datatracker.ietf.org/doc/html/rfc7523) (doc)
