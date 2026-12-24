---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

In other lessons, somebody issues the tokens (Entra, Keycloak, Google) and your application only checks them. In this one, **you** are the issuer.

I created a server with the **OpenIddict** library, asked it for a token, and called my API. I had two surprises:

| Configuration | The API answered |
|---|---|
| The default | **401** |
| Without encryption in the token | 200, but the `department` came **empty** |
| The same, telling where the data goes | 200, `department=sales` |

Both have a reason, and are below. But first, the most important question.

## Use Cases

- Your product gives access to partners, who create programs that call your API.
- The company cannot use an outside login service.
- Taking care of a server of this type that already exists.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with OpenIddict 7.10.1.

### Do you really need it?

OpenIddict makes the protocol. **The rest is yours**: login screen, password recovery, second factor, users, exchanging keys.

| Your situation | Choose |
|---|---|
| Only one application, with its own users | [Identity with cookie](authentication-and-authorization-fundamentals) |
| The company already has Entra or Google | [Use it](openid-connect-entra-id-and-bff) |
| I want ready screens and administration | Keycloak, on your server |
| I need total control over the tokens | OpenIddict (free) or Duende (paid for larger companies) |

### The server

```bash
dotnet add package OpenIddict.AspNetCore
dotnet add package OpenIddict.EntityFrameworkCore
```

```csharp
builder.Services.AddDbContext<DbContext>(o => { o.UseSqlite("Data Source=auth.db"); o.UseOpenIddict(); });

builder.Services.AddOpenIddict()
    .AddCore(o => o.UseEntityFrameworkCore().UseDbContext<DbContext>())
    .AddServer(o =>
    {
        o.SetTokenEndpointUris("connect/token");
        o.AllowClientCredentialsFlow();
        o.RegisterScopes("orders");
        o.AddEphemeralEncryptionKey().AddEphemeralSigningKey();      // only to study
        o.UseAspNetCore().EnableTokenEndpointPassthrough();
    });
```

It keeps everything in four tables: applications, permissions given, scopes and tokens.

Who can ask for a token? Only who you register:

```csharp
await applications.CreateAsync(new OpenIddictApplicationDescriptor
{
    ClientId = "worker",
    ClientSecret = "worker-secret",
    Permissions =
    {
        Permissions.Endpoints.Token,
        Permissions.GrantTypes.ClientCredentials,
        Permissions.Prefixes.Scope + "orders"
    }
});
```

Each application can do **only** what is in the list:

| Attempt | Answer |
|---|---|
| Wrong secret | 401 `invalid_client` |
| A scope that is not in the list | 400 `invalid_scope` |
| Sending user and password | 400 `unsupported_grant_type` |

The address that issues the token is a route of yours. OpenIddict checks the request before, and you say what goes inside:

```csharp
app.MapPost("/connect/token", (HttpContext context) =>
{
    var request = context.GetOpenIddictServerRequest()!;
    var identity = new ClaimsIdentity(OpenIddictServerAspNetCoreDefaults.AuthenticationScheme);
    identity.AddClaim(new Claim(Claims.Subject, request.ClientId!));
    identity.AddClaim(new Claim("department", "sales"));
    identity.SetScopes(request.GetScopes());
    identity.SetResources("orders-api");
    identity.SetDestinations(claim => [Destinations.AccessToken]);

    return Results.SignIn(new ClaimsPrincipal(identity),
        authenticationScheme: OpenIddictServerAspNetCoreDefaults.AuthenticationScheme);
});
```

### Surprise 1: the 401

By default, the token is **encrypted**. Only the server itself reads it. `AddJwtBearer`, in the API, does not know how to open it.

There are two solutions:

- `o.DisableAccessTokenEncryption()`: it becomes a [common JWT](jwt-bearer-and-aspnet-core-identity). It is the simplest. Anybody who holds the token can read the content, so do not put secrets in it.
- In the API, exchange `AddJwtBearer` for `OpenIddict.Validation`, which asks the server.

### Surprise 2: the data that disappeared

I put `department` in the identity, and it did not arrive. There was no error.

OpenIddict only copies to the token what has a **destination**. It is to prevent an internal piece of data from leaking without you noticing. This is the line that solves it:

```csharp
identity.SetDestinations(claim => [Destinations.AccessToken]);
```

In real code, decide claim by claim.

### Cancelling a token

I cancelled the token and called again:

| Who checks | After cancelling |
|---|---|
| The server | `"active": false` |
| The API with `AddJwtBearer` | **200, continues entering** |

The API checks only the signature and the expiration date. It never asks the server. So use a short life: the default is 1 hour, and you change it with `SetAccessTokenLifetime`.

### Before production

- **Keys.** The "ephemeral" ones disappear when the server restarts, and all the tokens stop working. Use `AddSigningCertificate` and `AddEncryptionCertificate`, with certificates from a [vault](secrets-and-managed-identities-key-vault-and-workload-identity).
- **Exchanging the key.** Publish the new one together with the old one, wait for the old tokens to expire, and only then remove it.
- **Login of people.** Use `AllowAuthorizationCodeFlow()` with `RequireProofKeyForCodeExchange()`. The login screen is yours.
- **Cleaning.** Expired tokens stay in the table. The `OpenIddict.Quartz` package erases them.
- **Vulnerable package.** With the versions of the test, the build warned `NU1903` because of `Microsoft.Bcl.Cryptography` 10.0.2. Add a direct reference to a newer version.

## Trade-offs

- **It is the door to everything.** A failure here opens all the applications. You need somebody who follows the updates.
- **If it goes down, nobody new enters.** The APIs continue accepting the tokens already issued.
- **The library is free, the work is not**: count the screens, the second factor and the support.

## Documentation Links

- [OpenIddict documentation](https://documentation.openiddict.com/) (doc)
- [Claim destinations, OpenIddict documentation](https://documentation.openiddict.com/configuration/claim-destinations) (doc)
- [Token formats, OpenIddict documentation](https://documentation.openiddict.com/configuration/token-formats) (doc)
- [Token storage, OpenIddict documentation](https://documentation.openiddict.com/configuration/token-storage) (doc)
- [Authorization storage, OpenIddict documentation](https://documentation.openiddict.com/configuration/authorization-storage) (doc)
- [Encryption and signing credentials, OpenIddict documentation](https://documentation.openiddict.com/configuration/encryption-and-signing-credentials) (doc)
- [openiddict-core, GitHub](https://github.com/openiddict/openiddict-core) (doc)
- [OpenIddict, NuGet Gallery](https://www.nuget.org/packages/OpenIddict) (doc)
- [GHSA-cxgj-hwwh-855g, OpenIddict security advisory](https://github.com/openiddict/openiddict-core/security/advisories/GHSA-cxgj-hwwh-855g) (doc)
- [Duende IdentityServer, Duende Software](https://duendesoftware.com/products/identityserver) (doc)
- [Duende pricing and licensing, Duende Software](https://duendesoftware.com/pricing) (doc)
- [RFC 6749: The OAuth 2.0 Authorization Framework, IETF](https://datatracker.ietf.org/doc/html/rfc6749) (doc)
- [RFC 7636: Proof Key for Code Exchange, IETF](https://datatracker.ietf.org/doc/html/rfc7636) (doc)
- [RFC 7009: OAuth 2.0 Token Revocation, IETF](https://datatracker.ietf.org/doc/html/rfc7009) (doc)
- [RFC 7662: OAuth 2.0 Token Introspection, IETF](https://datatracker.ietf.org/doc/html/rfc7662) (doc)
