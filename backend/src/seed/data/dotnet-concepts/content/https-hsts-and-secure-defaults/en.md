---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The same application, with `app.UseHttpsRedirection()`, asked in HTTP:

| Situation | Answer |
|---|---|
| It knows its HTTPS port | 307, "go to https" |
| It does not know it | **200, in HTTP, without encryption** |

In the second case nothing breaks. There is only one line in the log:

```text
Failed to determine the https port for redirect.
```

This lesson shows how to be sure that the HTTPS is working, and how not to help somebody who wants to steal passwords.

## Use Cases

- Moving a site from HTTP to HTTPS.
- Going back to the correct page after the login, with safety.
- Deciding what an API should do with HTTP.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, looking at the answers with `curl`.

### Saying which is the port

If the application itself listens in HTTPS, it discovers the port. If a [proxy](kestrel-iis-and-hosting-models) takes care of the HTTPS, say it:

```bash
ASPNETCORE_HTTPS_PORT=443
```

Test it with `curl -i http://your-site`. The answer must be `307` with `Location: https://...`.

### HSTS: the browser remembers

The redirect has a hole: the **first** request goes in HTTP, and somebody on the same Wi-Fi can change it. HSTS tells the browser: "from now on, only talk to me in HTTPS".

```csharp
if (!app.Environment.IsDevelopment())
    app.UseHsts();
app.UseHttpsRedirection();
```

```text
strict-transport-security: max-age=2592000
```

It is 30 days, in seconds. On `localhost` it is not sent, on purpose: it would disturb your other projects. In my test, it only appeared when I used another host name.

**Careful: there is no way to undo it.** If the HTTPS breaks, whoever visited the site does not enter for 30 days. Start small:

```csharp
builder.Services.AddHsts(o =>
{
    o.MaxAge = TimeSpan.FromHours(6);    // increase it when everything is fine
    o.IncludeSubDomains = false;         // true only if ALL of them have HTTPS
});
```

### The false site after the login

It is common for the login to receive the page to go back to:

```csharp
app.MapGet("/login-ok", (string returnUrl) => Results.Redirect(returnUrl));
```

```text
GET /login-ok?returnUrl=https://evil.com/phish
302  Location: https://evil.com/phish
```

The person clicks on a link of **your** site, does the login, and falls on a copy that asks for the password "again". Check it first:

```csharp
app.MapGet("/login-ok", (string? returnUrl) =>
    RedirectHttpResult.IsLocalUrl(returnUrl)
        ? Results.LocalRedirect(returnUrl!)
        : Results.Redirect("/"));
```

| `returnUrl` | Is it local? |
|---|---|
| `/panel` | Yes |
| `https://evil.com` | No |
| `//evil.com` | No |
| `/\evil.com` | No |

Do not make this check by hand. The last two start with `/`, and the browser takes them to the other site.

### And in an API?

Do not redirect: the client may have already sent the password in HTTP. Listen only in HTTPS, or answer 400. HSTS also does not help, because only browsers obey it.

## Trade-offs

- **307 is the default, and 308 is permanent**: the browser keeps the second one. Only change when you are sure.
- **`Preload` is almost forever**: it puts your site in a list that comes inside the browsers. Leaving it takes months.
- **`IsLocalUrl` does not say whether the person can see that page.** The permission is checked in the page itself.

## Documentation Links

- [Enforce HTTPS in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/enforcing-ssl) (doc)
- [What's new in ASP.NET Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
- [Configure ASP.NET Core to work with proxy servers and load balancers, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/proxy-load-balancer) (doc)
- [Prevent open redirect attacks in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/preventing-open-redirects) (doc)
- [HTTP Strict Transport Security Protocol, RFC 6797](https://www.rfc-editor.org/rfc/rfc6797) (doc)
