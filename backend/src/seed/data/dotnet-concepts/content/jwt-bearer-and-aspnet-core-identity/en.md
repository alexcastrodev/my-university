---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

A **JWT** is a signed text that says who the person is and until when it is valid. I sent several to an API, with the default configuration:

| Token | Answer |
|---|---|
| Correct | 200 |
| Made for another API | 401 |
| From another issuer | 401 |
| With a false signature | 401 |
| Expired 10 minutes ago | 401 |
| Expired **2 minutes** ago | **200** |

The last one is not a bug: there is a tolerance of **5 minutes**, in case the clocks are different. If your token is valid for 5 minutes, in practice it is valid for 10.

This lesson shows how to receive tokens in an API, and what to use if you need to keep the users yourself.

## Use Cases

- An API called by a mobile app or by another service.
- Using Entra ID, Keycloak, Auth0 or similar.
- A small system, with its own table of users.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### Receiving tokens

```csharp
builder.Services.AddAuthentication().AddJwtBearer(o =>
{
    o.Authority = "https://login.example.com";     // who issues; the keys come from there
    o.Audience = "orders-api";                     // for whom it was made
    o.MapInboundClaims = false;
    o.TokenValidationParameters.NameClaimType = "name";
    o.TokenValidationParameters.RoleClaimType = "role";
    o.TokenValidationParameters.ClockSkew = TimeSpan.FromSeconds(30);
});
```

Your API **does not create** tokens: it only checks the ones that somebody issued. If a token is refused, the reason comes in the `WWW-Authenticate` header of the answer:

```text
error="invalid_token", error_description="The issuer 'https://evil.example' is invalid"
```

### The administrator that was not recognized

The token had `"name": "Ana"` and `"role": "admin"`. See what the code received:

| Configuration | Name | `sub` | `IsInRole("admin")` |
|---|---|---|---|
| Default | null | null | Yes |
| `MapInboundClaims = false` | null | `user-42` | **No** |
| The one above, complete | `Ana` | `user-42` | Yes |

By default, .NET changes the names of the fields to very long ones, from an old standard. Turning it off gives back the original names, but then you need to say which one is the name and which one is the role. Do the three things together.

### A table of users of yours: Identity

If you do not have a login service, **ASP.NET Core Identity** keeps the users and checks the passwords:

```csharp
builder.Services.AddDbContext<AppDb>(o => o.UseSqlite("Data Source=app.db"));
builder.Services.AddIdentityApiEndpoints<IdentityUser>().AddEntityFrameworkStores<AppDb>();

app.MapIdentityApi<IdentityUser>();       // /register, /login, /refresh...

public class AppDb(DbContextOptions<AppDb> o) : IdentityDbContext<IdentityUser>(o);
```

It comes with good things ready:

- The password `123` was refused, with four reasons.
- After several wrong passwords, even the right one received 401: `LockedOut`.

The token that it gives is **not a JWT**. Only your application understands it.

### What logging out does not do

```text
login                            token
GET /me                          200
logout                           200
GET /me, with the same token     200
```

A token is valid until it expires, and nobody can take it back. What exists:

- **Short tokens**, of 5 to 15 minutes. The default of Identity is **1 hour**.
- **Cutting the renewal**: `UpdateSecurityStampAsync(user)`. After it, asking for a new token gave 401, but the old one continued until the end.

### Where to keep it, in the browser?

Not in `localStorage`: any malicious script on the page reads it. For sites, use a [cookie](authentication-and-authorization-fundamentals) with `HttpOnly`, or a server in the middle that [keeps the tokens](openid-connect-entra-id-and-bff).

### Without a password: passkeys

Since .NET 10, Identity accepts passkeys: the person enters with their fingerprint or face. It resists false sites. The ready screens only come in the Blazor template.

## Trade-offs

- **External service or Identity?** The external one gives login between several systems and a second factor, and costs money or maintenance. Identity is enough for only one application.
- **Never invent your own way of issuing tokens** or keeping passwords.
- **Check the packages below.** In December 2026, installing `JwtBearer` brought an old `Microsoft.Bcl.Cryptography`, with a known flaw. The build warned with `NU1903`, and referencing the new version directly in the project solved it.

## Documentation Links

- [Configure JWT bearer authentication in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/configure-jwt-bearer-authentication) (doc)
- [Use Identity to secure a Web API backend for SPAs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/identity-api-authorization) (doc)
- [Mapping, customizing, and transforming claims in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/claims) (doc)
- [Enable Web Authentication API (WebAuthn) passkeys, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/passkeys/) (doc)
- [Manage JSON Web Tokens in development with dotnet user-jwts, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/jwt-authn) (doc)
- [RFC 8725: JSON Web Token Best Current Practices, IETF](https://datatracker.ietf.org/doc/html/rfc8725) (doc)
