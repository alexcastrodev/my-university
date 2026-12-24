---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Somebody created a route and forgot the protection. I called it without a login:

| Application | Answer |
|---|---|
| Common | **200, with the data** |
| Closed by default | 401 |

The difference is only one configuration, which this lesson shows. Before it, two words that look the same:

- **Authentication**: who are you?
- **Authorization**: can you do this?

## Use Cases

- Asking for a login in an API or in a site.
- Letting only administrators in some routes.
- Letting each person see only what is theirs.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with a login by cookie.

### Three people, the same routes

Ana is an administrator, and Bob is not:

| Route | Without login | Bob | Ana |
|---|---|---|---|
| `/me` | 401 | 200 | 200 |
| `/admin` | 401 | **403** | 200 |
| `/doc/ana` | 401 | **403** | 200 |

- **401**: I do not know who you are. Log in.
- **403**: I know who you are, and you cannot.

### Setting it up

```csharp
builder.Services.AddAuthentication("cookie").AddCookie("cookie");
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("AdminOnly", p => p.RequireRole("admin"));

app.MapGet("/me", (ClaimsPrincipal user) => new { user.Identity!.Name }).RequireAuthorization();
app.MapGet("/admin", () => new { ok = true }).RequireAuthorization("AdminOnly");
```

The user is a `ClaimsPrincipal`: a list of information about them, called **claims**, such as the name and the role. In the login, after checking the password:

```csharp
var claims = new List<Claim> { new(ClaimTypes.Name, "ana"), new(ClaimTypes.Role, "admin") };
await context.SignInAsync(new ClaimsPrincipal(new ClaimsIdentity(claims, "cookie")));
```

Do not forget the second text of `ClaimsIdentity`. Without it, the person continues as not logged in.

### Close everything by default

```csharp
builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

app.MapGet("/", () => "public").AllowAnonymous();
```

Now, forgetting closes, instead of opening. Mark with `AllowAnonymous()` what is public: the home page, the login, the health check.

### Rules that depend on the data

"Only the owner can see the document" does not fit in an attribute, because you need to know whose it is:

```csharp
app.MapGet("/doc/{owner}", async Task<Results<Ok<string>, ForbidHttpResult>>
    (string owner, ClaimsPrincipal user, IAuthorizationService authz) =>
{
    var result = await authz.AuthorizeAsync(user, owner, new OwnerRequirement());
    return result.Succeeded ? TypedResults.Ok(owner) : TypedResults.Forbid();
}).RequireAuthorization();

public record OwnerRequirement : IAuthorizationRequirement;

public class OwnerHandler : AuthorizationHandler<OwnerRequirement, string>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context, OwnerRequirement requirement, string owner)
    {
        if (context.User.Identity?.Name == owner) context.Succeed(requirement);
        return Task.CompletedTask;                // without Succeed, it is a no
    }
}

builder.Services.AddSingleton<IAuthorizationHandler, OwnerHandler>();
```

Do not forget this check: a person changing the number in the URL and seeing the data of another is one of the most common flaws in APIs.

### Cookie or token?

| | Cookie | [Token (JWT)](jwt-bearer-and-aspnet-core-identity) |
|---|---|---|
| Who sends it | The browser, alone | Your code |
| Good for | Sites | Mobile apps, other services |
| Needs care with | [CSRF](csrf-protection-antiforgery-tokens-and-fetch-metadata) | Where to keep it |

### A redirect in the place of 401

Without a login, `/me` gave 401, but a route that returns simple text gave **302**, to a login page. Since .NET 10, what looks like an API receives 401, and the rest is redirected. To force it: `.DisableCookieRedirect()`.

### The order matters

I put `UseAuthorization` before `UseAuthentication`. It compiled, it ran, and **Ana received 401 on everything**, even logged in. In a common project, do not call either of the two: ASP.NET Core puts them in the right order. The exception is when you use [CORS](cors-for-spa-and-wasm-clients): then write the three, with `UseCors` first.

## Trade-offs

- **Whoever is logged in stays logged in.** If you block an account, the cookie continues being valid until it expires.
- **403 confirms that the thing exists.** For a private document, a 404 tells less.
- **Files of the site can stay outside the rule**, if they are served [before the authorization](static-files-and-mapstaticassets).

## Lab

In this lab you get an API where the endpoints already exist but there is no security at all: every protected endpoint fails with a `500` because no authentication or authorization service is registered. Your job is to wire the cookie scheme, a fallback policy, role, claim and custom-requirement policies and a resource-based check. The core idea is to be able to predict, for each request, whether it gets a 200, a 401, a 403 or a redirect, and why.

**The scenario**

The `/login` endpoint signs in whoever asks without a password (demo only, it must never ship), so the tests can create `ana` (role `admin`, department `sales`, age 30) and `bob` (age 16) with a real cookie. No Docker and no external identity provider. Everything lives in `Program.cs` and `Requirements.cs`.

- `/public`, `/fallback`, `/text`, `/text-401`, `/me`: endpoints to compare anonymous access, the fallback policy and the default policy.
- `/admin`, `/sales`, `/adult`: endpoints for the named policies.
- `/doc/{owner}`: uses `IAuthorizationService` to check whether the user owns the document.
- `Requirements.cs`: `MinimumAgeRequirement` with `MinimumAgeHandler`, and `OwnerRequirement` with `OwnerHandler` (resource-based).

`/fallback` has no metadata on purpose: only the fallback policy can protect it.

**What you will do, step by step**

1. **Register the services (TODO-00 and TODO-01).** Register authentication with the cookie scheme as the default and register `MinimumAgeHandler` and `OwnerHandler` as singleton `IAuthorizationHandler` services.
2. **Close everything by default (TODO-02).** Use `AddAuthorizationBuilder` and set a fallback policy that requires an authenticated user, so an endpoint without any authorization metadata is still closed.
3. **Create the named policies (TODO-03).** `AdminOnly` (role `admin`), `Sales` (claim `department` equal to `sales`) and `Adult` (a `MinimumAgeRequirement` of 18).
4. **Sign in with an authenticated identity (TODO-04).** In `/login`, an identity only counts as authenticated when it has an authentication type. Create it with the cookie scheme name and sign the principal in.
5. **Open and close endpoints (TODO-05, TODO-06 and TODO-07).** Make `/public` anonymous, require an authenticated user (the default policy, no name) on `/text` and `/me`, and make `/text-401` require authentication but answer 401 instead of redirecting to the login page.
6. **Attach the policies (TODO-08).** Protect `/admin`, `/sales` and `/adult` with the policy of the same name.
7. **Write the handlers (TODO-09 and TODO-10).** `MinimumAgeHandler` reads the `age` claim and calls `context.Succeed(requirement)` when it parses to a number greater than or equal to `requirement.Age`; otherwise it does nothing (an unmet requirement is a 403). `OwnerHandler` succeeds only when the user's `Identity.Name` equals the resource (the document owner).

**How you know you are done**

`dotnet test` is all green. You should be able to look at any endpoint and say 200, 401, 403 or redirect, and explain the difference between authentication (who you are) and authorization (what you may do). Notice which endpoints redirect to `/Account/Login` and which answer 401, and why, and why a user without the `age` claim gets 403 on `/adult`.

**Optional challenges**

- **TODO-11:** add `/admin-redirect`, protected by `AdminOnly`, that keeps redirecting an anonymous caller to the login page even though it returns JSON (`AllowCookieRedirect`).
- **TODO-12:** in the tests, replace the cookie scheme with a test scheme that authenticates from an `X-Test-User` header (`ConfigureTestServices`), so a test needs no `/login` call.

**Prerequisites:** basic Minimal APIs, middleware order (the pipeline lab) and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. In the starter state the protected endpoints answer 500 and the tests fail, with each TODO marked in a comment in `Program.cs` and `Requirements.cs`.

## Documentation Links

- [Overview of ASP.NET Core Authentication, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/) (doc)
- [Policy-based authorization in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/policies) (doc)
- [Authentication and authorization in minimal APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/security) (doc)
- [Resource-based authorization in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/resource-based) (doc)
- [Use cookie authentication without ASP.NET Core Identity, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/cookie) (doc)
- [Cookie login redirects are disabled for known API endpoints, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/breaking-changes/10/cookie-authentication-api-endpoints) (doc)
