---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

"Enter with Google", "enter with the company account": the person types the password on **another** site, and comes back to yours already identified. This standard is called **OpenID Connect** (OIDC).

I put my application behind a proxy, and asked it where the person should come back to:

| Configuration | Address sent |
|---|---|
| Only `UseForwardedHeaders()` | `http://127.0.0.1:5655/signin-oidc` |
| The three lines, in order | `https://shop.com/signin-oidc` |

With the first, the provider refuses: it only accepts addresses that you registered. The solution is below. First, how the login works.

## Use Cases

- Employees entering with the company account (Microsoft Entra ID).
- Using Keycloak, Auth0 or Google instead of keeping passwords.
- A front end in Angular or React that calls protected APIs.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with a small provider written for the test. I did not use a real Entra: what is only about it came from the documentation.

### Setting it up

```bash
dotnet add package Microsoft.AspNetCore.Authentication.OpenIdConnect
```

```csharp
builder.Services.AddAuthentication(o =>
{
    o.DefaultScheme = "cookie";
    o.DefaultChallengeScheme = "oidc";
})
.AddCookie("cookie")
.AddOpenIdConnect("oidc", o =>
{
    o.Authority = "https://login.example.com";
    o.ClientId = "shop";
    o.ClientSecret = builder.Configuration["Oidc:Secret"];
    o.ResponseType = "code";                                 // the default is another, older one
    o.MapInboundClaims = false;
    o.TokenValidationParameters.NameClaimType = "name";
});
builder.Services.AddAuthorization();
```

There are two pieces: the **OIDC** makes the login once, and the **cookie** remembers the person afterwards.

### What happens in the login

```text
1. GET /me                     302, to the provider
2. The person types the password there
3. POST /signin-oidc           the browser brings back a code
4. Your server exchanges the code for tokens, without the browser
5. 302 /me                     with a cookie
```

In step 4, your server proves that it was the one that started, with a secret called **PKCE**. Whoever steals only the code cannot do anything with it.

After that, I made 6 more requests, and the provider received **none**. The cookie is enough.

### Behind a proxy

ASP.NET Core adds the authentication alone, and puts it **before** your code. So the login ran before it read the headers of the proxy. Write the three lines:

```csharp
app.UseForwardedHeaders();
app.UseAuthentication();
app.UseAuthorization();
```

Or turn on the variable `ASPNETCORE_FORWARDEDHEADERS_ENABLED=true`, which puts it in the right place. See also [who to trust](kestrel-iis-and-hosting-models).

### The two most common errors

| Message | Reason |
|---|---|
| `Correlation failed.` | The cookie of the start of the login did not come back: it took more than 15 minutes, or the address changed |
| `Unable to unprotect the message.State.` | You have two servers, and each one has its own key |

I repeated the second: with separate keys, 500. With [shared keys](data-protection-key-ring-and-purposes), it worked.

### Logging out has two parts

```csharp
app.MapPost("/logout", () => Results.SignOut(
    new AuthenticationProperties { RedirectUri = "/" }, ["cookie", "oidc"]));
```

If you erase only the cookie, the person continues logged in at the provider, and the next click enters without asking for a password. On a shared computer, this is a problem.

### Calling an API for the user

With `o.SaveTokens = true`, the tokens stay inside the cookie, encrypted. It grew from 1,371 to **5,700** characters, sent in every request.

For a front end in JavaScript, do not give it the token. Let your server call the API:

```csharp
app.MapGet("/bff/orders", async (HttpContext context, IHttpClientFactory factory) =>
{
    var request = new HttpRequestMessage(HttpMethod.Get, "https://api.example.com/orders");
    request.Headers.Authorization = new("Bearer", await context.GetTokenAsync("access_token"));

    var response = await factory.CreateClient().SendAsync(request);
    return Results.Text(await response.Content.ReadAsStringAsync(), statusCode: (int)response.StatusCode);
}).RequireAuthorization();
```

This pattern is the **BFF** (*backend for frontend*). A malicious script on the page does not find any token to steal. As the login is by cookie, protect the routes that change data [against CSRF](csrf-protection-antiforgery-tokens-and-fetch-metadata).

### Microsoft Entra ID

You can use the same code above, with `https://login.microsoftonline.com/<tenant>/v2.0`. The package `Microsoft.Identity.Web` makes it easier, principally in the APIs:

```csharp
builder.Services.AddAuthentication().AddMicrosoftIdentityWebApi(builder.Configuration.GetSection("AzureAd"));

app.MapGet("/orders", () => "...").RequireAuthorization().RequireScope("access_as_user");
```

In the token, `scp` is what the application can do **for a user**, and `roles` is what somebody can do alone.

To identify the person in your database, use `oid` with `tid`. The e-mail can change, and `sub` is different in each application.

## Trade-offs

- **You depend on the provider.** If it goes down, nobody new enters.
- **The token inside the cookie expires, and nobody renews it for you.** For long sessions, use `Microsoft.Identity.Web` or renew it in your code.
- **Do not write this protocol by hand.** Each step has a check that is easy to forget.

## Documentation Links

- [Configure OpenID Connect Web (UI) authentication in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/configure-oidc-web-authentication?view=aspnetcore-10.0) (doc)
- [Quickstart: Protect an ASP.NET Core Web API, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msidweb/getting-started/quickstart-webapi) (doc)
- [Implement authorization in web APIs with Microsoft.Identity.Web, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msidweb/authentication/authorization) (doc)
- [Call downstream APIs from web apps, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msidweb/call-downstream-apis/from-web-apps) (doc)
- [Access tokens in the Microsoft identity platform, Microsoft Learn](https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens) (doc)
- [RFC 10017: OAuth 2.0 for Browser-Based Applications, IETF](https://datatracker.ietf.org/doc/html/rfc10017) (doc)
