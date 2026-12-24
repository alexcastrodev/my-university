---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A page shows what the person searched for: "Results for **shoes**". And if they search for `<script>...</script>`?

I made this page with the error on purpose, and opened it in Chrome, with different protections:

| Protection | The script of the page | The script of the attacker |
|---|---|---|
| None | ran | **ran** |
| CSP with `'unsafe-inline'` | ran | **ran** |
| CSP with a nonce | ran | blocked |
| Text converted before showing | ran | blocked |

This attack is called **XSS**. With it, somebody can read the page and act in the name of whoever is logged in. The last line is the real correction. **CSP** is the seat belt: it protects on the day you forget.

## Use Cases

- Preparing an application to go to production.
- Answering a security report that asks for headers.
- Reviewing code with an eye on the most common errors.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, and opened the pages in Chrome.

### The headers

They are instructions for the browser. Put this at the beginning of `Program.cs`:

```csharp
app.Use((context, next) =>
{
    var nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(16));
    context.Items["nonce"] = nonce;

    context.Response.OnStarting(() =>
    {
        var headers = context.Response.Headers;
        headers.XContentTypeOptions = "nosniff";
        headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
        headers.ContentSecurityPolicy = $"default-src 'self'; script-src 'self' 'nonce-{nonce}'; " +
            "object-src 'none'; base-uri 'self'; frame-ancestors 'none'";
        return Task.CompletedTask;
    });
    return next(context);
});
```

| Header | What it does |
|---|---|
| `X-Content-Type-Options: nosniff` | the browser does not guess that a text is a script |
| `Referrer-Policy` | other sites do not see the full address, which may have data |
| `Content-Security-Policy` | says which scripts can run |
| `frame-ancestors 'none'` | nobody puts your page inside another |

HTTPS has its own header, [HSTS](https-hsts-and-secure-defaults).

### The nonce

It is a random number, new in each answer. Only the scripts that have it run:

```html
<script nonce="@Context.Items["nonce"]">
    start();
</script>
```

The attacker does not know the number, so theirs does not run. The attack by `onerror="..."` in an image was blocked too.

Do not solve a complaint of the CSP with `'unsafe-inline'`. In the table, it was the same as having nothing.

### Why `OnStarting`?

I made a page give an error, and looked at the headers of the 500:

| How I wrote it | Appeared in the 500? |
|---|---|
| Directly, `Headers["X"] = ...` | **no** |
| Inside `OnStarting` | yes |

When there is an error, ASP.NET Core erases the headers already written. `OnStarting` writes at the last second.

### Turning it on without breaking the site

Use first the name `Content-Security-Policy-Report-Only`. The browser only warns in the console, and blocks nothing. Correct what appears, and then exchange the name.

### The errors that no header solves

**Pasting text in the SQL.** I searched for the orders of `x' or 1=1 --`:

```csharp
db.Orders.FromSqlRaw("select * from Orders where Owner = '" + owner + "'");     // 2 orders, of everybody
db.Orders.FromSql($"select * from Orders where Owner = {owner}");               // 0
```

The compiler warns about the first, with `EF1003`.

**Showing without converting.** Razor and Blazor convert alone. The danger is in `Html.Raw` and `MarkupString`: never with text from a user.

**Trusting the number in the address.** Is `/orders/2` of whoever is asking? Being logged in is not enough. Filter by the owner:

```csharp
var order = await db.Orders.FirstOrDefaultAsync(o => o.Id == id && o.Owner == user.Identity!.Name);
```

This is number 1 of the OWASP list, the most common errors on the web.

**Accepting more fields than you should.** If the route receives the entity `User`, somebody sends `"isAdmin": true`. Receive a [type with only the permitted fields](parameter-binding-and-endpoint-filters).

### The rest of the list

- **Packages**: `dotnet list package --vulnerable` shows the ones with a known failure.
- **Passwords**: out of [the repository](secrets-and-managed-identities-key-vault-and-workload-identity).
- **Too many attempts**: [limit them](rate-limiting-and-request-timeouts).
- **Errors**: never show the technical details to the user.

## Trade-offs

- **CSP gives work** in a site with many outside scripts, such as ads. For an API that only answers JSON, it changes almost nothing.
- **A cache of the whole page and a nonce do not match**: everybody would receive the same number.
- **Headers do not replace correction.** They reduce the damage of an error, and do not remove it.

## Lab

In this lab you get a small API with a page that has an inline script and two user endpoints. No security header is set and the safe endpoint still binds the entity. You write the middleware, wire it, and fix the binding. The tests use `WebApplicationFactory` and compare header strings and nonces, so no browser is needed. The lab targets `net10.0`. No Docker.

**The scenario**

`Program.cs` serves `/` (HTML with an inline script), `/api/ping`, `/users/unsafe` (left vulnerable on purpose, to show the hole) and `/users/safe`. `SecurityHeadersMiddleware` is an empty shell with a `NonceKey` constant.

**What you will do, step by step**

1. **Generate the nonce (TODO-00).** 16 random bytes, Base64, new for every request, stored in `HttpContext.Items`.
2. **Set the static headers (TODO-01).** `nosniff`, `Referrer-Policy`, `Permissions-Policy`, inside `Response.OnStarting`.
3. **Set the CSP (TODO-02).** With the nonce, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'` and no `unsafe-inline`.
4. **Wire it (TODO-03 and TODO-04).** Add the middleware to the pipeline and put the request's nonce on the inline script.
5. **Stop the overposting (TODO-05).** Bind `CreateUserRequest` on `/users/safe` and build the `User` on the server.

**How you know you are done**

`dotnet test` is green. You should be able to say why the 404 response also carries the headers, why two requests must not share a nonce, and why the unsafe test still passes after you fix the safe endpoint.

## Documentation Links

- [OWASP Top 10:2025](https://top10.owasp.org/2025) (doc)
- [Enforce a Content Security Policy for ASP.NET Core Blazor, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/security/content-security-policy) (doc)
- [Content Security Policy (CSP), MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP) (doc)
- [NetEscapades.AspNetCore.SecurityHeaders, NuGet](https://www.nuget.org/packages/NetEscapades.AspNetCore.SecurityHeaders) (doc)
- [Safe storage of app secrets in development in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/app-secrets) (doc)
- [How to customize System.Text.Json: handle missing members, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/missing-members) (doc)
- [Mass Assignment Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Mass_Assignment_Cheat_Sheet.html) (doc)
