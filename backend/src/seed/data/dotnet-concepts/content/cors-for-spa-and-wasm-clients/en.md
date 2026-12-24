---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I called my API pretending to be a site that it does not know:

```text
GET /    Origin: http://evil.test

200 OK
rodou 3
```

The API ran and answered. But, in a browser, the page of that site would receive only an error: `blocked by CORS policy`.

**CORS** is a rule of the **browser**: the page of one address cannot read the answer of another, unless that other allows it. The server only sends the permission. The one who blocks is the browser.

This is why it works in `curl` and in Postman, and fails in the front end.

## Use Cases

- A front end in Angular or React on `localhost:4200`, and the API on `localhost:5000`.
- A site on `shop.com` that calls `api.shop.com`.
- Understanding an error that does not appear in the log of the server.

## Deep Dive

I ran the server on .NET 10.0.16 and 11.0.1. The messages of the browser are from Chrome.

### Releasing your front end

```csharp
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins("https://shop.com")
    .WithMethods("GET", "POST")
    .WithHeaders("Content-Type")));

var app = builder.Build();
app.UseCors();
app.UseAuthentication();   // write these two, if the API has a login
app.UseAuthorization();
```

Now the answer has one more line, and the browser accepts it:

```text
Access-Control-Allow-Origin: https://shop.com
```

### The question before

For a `PUT`, a JSON or an `Authorization` header, the browser asks before sending. It is the **preflight**, a request with the `OPTIONS` method:

```text
OPTIONS /
Access-Control-Request-Method: PUT

204
Access-Control-Allow-Methods: GET,POST
```

`PUT` is not in the list, so the browser does not even send the real request. In DevTools, you see an `OPTIONS` and nothing after it.

### The four most common errors

| Error | What happens |
|---|---|
| `WithOrigins("https://shop.com/")`, **with a slash at the end** | No permission is sent, and there is no warning |
| `127.0.0.1` in the place of `localhost` | They are different addresses |
| `UseCors` **after** `UseAuthorization` | See below |
| `AllowAnyOrigin()` with `AllowCredentials()` | The application gives an error, and explains |

In the third, a person without a login receives:

```text
UseCors before    401 + Access-Control-Allow-Origin    the page sees the 401
UseCors after     401                                  the page sees a CORS error
```

And you spend the afternoon looking for a CORS problem, when it was only the login that expired.

It also happens if you write **only** `app.UseCors()`: ASP.NET Core adds the authorization alone, and puts it before. This is why the example has the three lines.

### With cookies

It needs both sides to agree:

```csharp
p.WithOrigins("https://shop.com").AllowAnyHeader().AllowAnyMethod().AllowCredentials();
```

```javascript
fetch("https://api.shop.com/orders", { credentials: "include" });
```

### A header that the page does not see

The API sent `X-Total: 42`, and the JavaScript read `null`. Release it with `.WithExposedHeaders("X-Total")`.

### It does not protect your API

Anybody calls it with `curl`, without asking the browser. CORS protects the **user**, against other sites that they visit. To protect the API, use [authentication](authentication-and-authorization-fundamentals).

And do not write `AllowAnyOrigin()` "only so that it works": with cookies it is not valid, and without them you gave permission to all the sites.

## Trade-offs

- **The best CORS is none**: if the front end and the API are on the same address, with a [proxy](reverse-proxy-and-api-gateway-with-yarp) in front, the browser does not ask anything.
- **The preflight doubles the requests.** `SetPreflightMaxAge(TimeSpan.FromMinutes(10))` keeps the answer, and delays changes in the rule by up to 10 minutes.
- **Keep the addresses in the configuration**, because they change between development and production.

## Documentation Links

- [Enable Cross-Origin Requests (CORS) in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/cors) (doc)
- [Cross-Origin Resource Sharing (CORS), MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) (doc)
- [Fetch Standard: CORS protocol](https://fetch.spec.whatwg.org/#http-cors-protocol) (doc)
- [Call a web API from ASP.NET Core Blazor, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/call-web-api) (doc)
- [Use the IHttpClientFactory, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/httpclient-factory) (doc)
