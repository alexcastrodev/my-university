---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

When a program calls your API, there is nobody to type a password. There are two common ways of proving who is calling: a **certificate** or an **API key**.

I configured the server to **require** a certificate, and called it without one:

| Order in the code | Result |
|---|---|
| First the address, then the requirement | **200, it entered** |
| First the requirement, then the address | connection refused |

There was no error nor warning. The requirement was simply ignored. So here is the first rule of this lesson: **always test the access that should fail**.

## Use Cases

- Two services of the company talking to each other.
- A partner that calls your API every night.
- A bank or government integration, which usually demands a certificate.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, on Linux, with certificates made for the test.

### Which one to choose

| | API key | Certificate (mTLS) |
|---|---|---|
| What the client keeps | a text | a file with a private key |
| Does the secret travel? | yes, in every request | **never** |
| Expires alone | no | yes |
| Work to maintain | little | a lot |

For partners, the key is almost always enough. Between services in Azure, prefer a [managed identity](secrets-and-managed-identities-key-vault-and-workload-identity).

### API key: creating it

```csharp
var id = RandomNumberGenerator.GetHexString(8, lowercase: true);
var secret = RandomNumberGenerator.GetHexString(64, lowercase: true);

var show = $"shop_{id}_{secret}";                                    // show it only once
var save = SHA256.HashData(Encoding.UTF8.GetBytes(secret));          // keep only this
```

- **The prefix** (`shop_`) helps to find a key that leaked to a repository.
- **The `id`** serves to find the record without searching everything.
- **The hash** prevents whoever steals the database from using the keys.

Here SHA-256 is right, unlike with [passwords](cryptography-hashing-hmac-aes-gcm-and-password-hashing): the secret is random and long, and nobody guesses it. It took less than 1 microsecond.

### API key: checking it

```csharp
public class ApiKeyHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder,
    Dictionary<string, (string Client, byte[] Hash)> keys)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        string? sent = Request.Headers["X-Api-Key"];
        if (sent is null) return Task.FromResult(AuthenticateResult.NoResult());

        var parts = sent.Split('_');                          // shop_<id>_<secret>
        if (parts.Length != 3 || !keys.TryGetValue(parts[1], out var saved)
            || !CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(parts[2])), saved.Hash))
            return Task.FromResult(AuthenticateResult.Fail("invalid key"));

        var identity = new ClaimsIdentity([new Claim(ClaimTypes.Name, saved.Client)], Scheme.Name);
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), Scheme.Name)));
    }
}
```

```csharp
builder.Services.AddAuthentication("ApiKey")
    .AddScheme<AuthenticationSchemeOptions, ApiKeyHandler>("ApiKey", null);
```

In the example, `keys` is a dictionary. In real life, it is a table.

Without a key, with a wrong key or with any text: 401 in all three.

### Exchanging a key without stopping the partner

Let each client have **two** keys at the same time: create the second, wait for them to exchange it, and cancel the first. In the test, the old one started giving 401 and the new one continued with 200.

### Certificate: the idea

In normal HTTPS, only the server shows a certificate. In **mTLS** (*mutual* TLS), the client shows one too. It proves that it has the private key without ever sending it.

```bash
dotnet add package Microsoft.AspNetCore.Authentication.Certificate
```

First, Kestrel asks for the certificate:

```csharp
builder.WebHost.ConfigureKestrel(kestrel =>
{
    kestrel.ConfigureHttpsDefaults(https =>                    // before the ListenAnyIP
    {
        https.ClientCertificateMode = ClientCertificateMode.AllowCertificate;
        https.AllowAnyClientCertificate();                     // who checks it is the next part
    });
    kestrel.ListenAnyIP(5001, listen => listen.UseHttps(serverCertificate));
});
```

After, ASP.NET Core checks whether it is good, and who it is:

```csharp
var companyCa = X509CertificateLoader.LoadCertificateFromFile("company-ca.crt");

builder.Services.AddAuthentication(CertificateAuthenticationDefaults.AuthenticationScheme)
    .AddCertificate(o =>
    {
        o.ChainTrustValidationMode = X509ChainTrustMode.CustomRootTrust;
        o.CustomTrustStore = [companyCa];
        o.RevocationMode = X509RevocationMode.NoCheck;          // see below
    });

builder.Services.AddAuthorization(o =>
    o.AddPolicy("billing", p => p.RequireClaim(ClaimTypes.Dns, "billing")));
```

I tried everything:

| Certificate | Route without login | Route with login | Route with the `billing` policy |
|---|---|---|---|
| None | 200 | 403 | 403 |
| Of `billing` | 200 | 200 | 200 |
| Of `reports`, from the same company | 200 | 200 | **403** |
| With the name `billing`, made by somebody else | 200 | 403 | 403 |
| Expired | 200 | 403 | 403 |

Two lessons from the table:

- **Being from the company is not enough.** Without the policy, `reports` enters where only `billing` should.
- **Only the routes with `RequireAuthorization()` are protected.** With `AllowAnyClientCertificate()`, any certificate passes the first door.

The client only needs to load its file:

```csharp
var handler = new HttpClientHandler();
handler.ClientCertificates.Add(X509CertificateLoader.LoadPkcs12FromFile("billing.pfx", password));
var client = new HttpClient(handler);
```

### Behind a proxy

If the nginx receives the HTTPS, it is the one that sees the certificate, and passes it to you in a header. Your application reads it with `AddCertificateForwarding`.

I called the application directly and wrote the header by hand, only with the **public** part of the certificate, which is not secret. Result: **200**.

So nobody can reach the application without passing through the proxy, and the proxy must always erase the header that arrives from outside.

### Cancelled certificates

By default, .NET asks the company that issued it whether the certificate was cancelled. If it does not get an answer, it **refuses**. With a private company that does not publish this list, everybody is left outside. That is why the example uses `NoCheck`.

The price: a stolen certificate is valid until it expires. Use short deadlines, of days, or keep a list of who can enter.

## Trade-offs

- **Certificates expire.** It is the most common cause of a sudden stop. Put an alert weeks before.
- **An API key is a password in transit.** Only HTTPS, never in the URL, and never in the log.
- **Neither says which user it is**, only which program. For that, use a [token](oauth-2-clients-in-dotnet-code-pkce-client-credentials-and-device-flow).

## Documentation Links

- [Configure certificate authentication in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/certauth) (doc)
- [Kestrel endpoints and HTTPS configuration, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/kestrel/endpoints) (doc)
- [ClientCertificateMode enum, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.server.kestrel.https.clientcertificatemode) (doc)
- [CertificateAuthenticationOptions, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.authentication.certificate.certificateauthenticationoptions) (doc)
- [Configure ASP.NET Core to work with proxy servers and load balancers, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/proxy-load-balancer) (doc)
- [X509ChainPolicy.CustomTrustStore, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.x509certificates.x509chainpolicy.customtruststore) (doc)
- [SocketsHttpHandler.SslOptions, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.socketshttphandler.ssloptions) (doc)
- [HttpClientHandler.ClientCertificates, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.httpclienthandler.clientcertificates) (doc)
- [CryptographicOperations.FixedTimeEquals, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.cryptographicoperations.fixedtimeequals) (doc)
- [RFC 8705, OAuth 2.0 Mutual-TLS Client Authentication and Certificate-Bound Access Tokens, IETF](https://datatracker.ietf.org/doc/html/rfc8705) (doc)
- [RFC 5280, Internet X.509 PKI Certificate and CRL Profile, IETF](https://datatracker.ietf.org/doc/html/rfc5280) (doc)
- [RFC 6960, Online Certificate Status Protocol, IETF](https://datatracker.ietf.org/doc/html/rfc6960) (doc)
