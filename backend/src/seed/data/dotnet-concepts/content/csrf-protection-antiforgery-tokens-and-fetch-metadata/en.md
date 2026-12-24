---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You are logged in at the bank, and open another site. It has this:

```html
<!-- on evil.example -->
<form action="https://bank.example/transfer" method="post">
  <input type="hidden" name="to" value="eva">
</form>
<script>document.forms[0].submit()</script>
```

The browser sends the form **with your cookie of the bank**. For the server, it was you. This attack is called **CSRF**.

I sent this same request to a new application, with a route that receives a form:

| | Form of the site itself | Form of another site |
|---|---|---|
| .NET 11, without configuring anything | 200 | **400, blocked** |
| .NET 10, without configuring anything | **500** | 500 |
| Both, with `UseAntiforgery()` and the token | 200 | 400 |

## Use Cases

- Any application with a login by cookie and forms.
- Understanding a 400 or a 500 that appeared in a form.
- Receiving a webhook from a payment service.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1. I wrote the headers by hand, as a browser would send them.

### Two protections

**1. The header of the browser** (.NET 11, turned on alone). The browser says where the request came from, in `Sec-Fetch-Site`, and the page cannot lie:

| `Sec-Fetch-Site` | Answer |
|---|---|
| `same-origin`: the site itself | 200 |
| `cross-site`: another site | 400 |
| `same-site`: a subdomain, such as `blog.shop.com` | 400 |
| Without the header: `curl`, a mobile app | 200 |

The last is on purpose: the attack needs a browser.

**2. The token** (all versions). Your page receives a secret in a hidden field. The other site can send your cookie, but cannot read the field.

```csharp
builder.Services.AddAntiforgery();
var app = builder.Build();
app.UseAntiforgery();
```

Razor Pages, MVC and Blazor put the field in the form alone. With JavaScript, ask for the token:

```csharp
app.MapGet("/token", (HttpContext context, IAntiforgery antiforgery) =>
    antiforgery.GetAndStoreTokens(context).RequestToken);
```

And send it in the `RequestVerificationToken` header.

If you have the two, the token decides: without it, even the site itself received 400.

### The 500 of .NET 10

A minimal API with `[FromForm]` **requires** protection. In .NET 10, if you do not call `UseAntiforgery()`, it does not even run. It is good: better an error than a hole.

### And an API with JSON?

The request with JSON, from another site, received **200**. Is it a hole? Normally not: to send JSON, the browser [asks permission first](cors-for-spa-and-wasm-clients), and your API denies it. When I tried to disguise the JSON as plain text, which does not need permission, the answer was 415.

It becomes a hole if you:

- allow any origin in CORS, with cookies;
- change data in a `GET`.

If the login is by a token in the header, and not by cookie, this attack does not exist.

### Receiving from another site on purpose

A payment service will send a form to you, and does not have your token:

```csharp
app.MapPost("/webhook", ([FromForm] string eventName) => "ok").DisableAntiforgery();
```

Now any site can call it. So, check a [signature](cryptography-hashing-hmac-aes-gcm-and-password-hashing) before believing it.

## Trade-offs

- **Do not turn it off so that the form works.** A 400 almost always is a token missing, or [different keys](data-protection-key-ring-and-purposes) between servers.
- **`SameSite=Lax` in the cookie helps**, and is the default of the login cookie. But it does not protect against another subdomain of yours.
- **It does not protect against a script inside your page** (XSS): it reads the token as your page does.

## Lab

In this lab you get an API where the form endpoints exist but none of the wiring: no antiforgery services, no CORS policy, no token endpoint and no opt-out for the webhook. You wire them and read each status code as the verdict of a specific mechanism. The tests play the browser by adding `Sec-Fetch-Site` and `Origin` headers through `WebApplicationFactory`, so no browser is needed. The lab targets `net11.0` and needs the .NET 11 SDK. No Docker.

**The scenario**

`Program.cs` has `/transfer` (a form), `/webhook` (a form posted by a payment provider, guarded by a shared secret), `/partner-transfer` (a form posted by a trusted partner site), `/api/transfer` (JSON) and `/token`. A configuration key, `Csrf:UseTokens`, lets one app show both phases: the automatic check alone, then the token as the final verdict.

**What you will do, step by step**

1. **Register the services (TODO-00 and TODO-01).** `AddAntiforgery()` and a `partner` CORS policy for `https://partner.example` with `AllowCredentials()`.
2. **Wire the pipeline (TODO-02 and TODO-03).** `UseCors()`, and `UseAntiforgery()` only when `Csrf:UseTokens` is true.
3. **Issue a token (TODO-04).** In `/token` call `GetAndStoreTokens` and answer the field name and the request token.
4. **Open the two exceptions (TODO-05 and TODO-06).** `.DisableAntiforgery()` on `/webhook` and `.RequireCors("partner")` on `/partner-transfer`.

**How you know you are done**

`dotnet test` is green. For each test you should be able to say whether the 400, 200 or 401 came from the automatic check, the token, CORS or the webhook secret, and why `/api/transfer` is 200 in every phase. Notice that a valid token passes even when the headers say `cross-site`.

## Documentation Links

- [Prevent Cross-Site Request Forgery (XSRF/CSRF) attacks in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/anti-request-forgery) (doc)
- [Blazor SSR defers antiforgery validation to middleware, breaking change, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/breaking-changes/11/blazor-server-side-rendering-deferred-cross-site-request-forgery-protection) (doc)
- [Enable Cross-Origin Requests (CORS) in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/cors) (doc)
- [Sec-Fetch-Site, MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-Fetch-Site) (doc)
- [Fetch Metadata Request Headers, W3C](https://www.w3.org/TR/fetch-metadata/) (doc)
- [Cross-Site Request Forgery Prevention Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) (doc)
