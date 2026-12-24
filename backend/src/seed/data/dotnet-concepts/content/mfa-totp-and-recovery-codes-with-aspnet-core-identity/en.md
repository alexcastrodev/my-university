---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Passwords leak. With a **second factor**, the password alone is not enough: a code from the cell phone is also necessary, which changes every 30 seconds. This code is called **TOTP**, and apps such as Google Authenticator generate it.

ASP.NET Core Identity already does this. But I tested one thing: I entered with a code, and another person, in another browser, used **the same code** right afterwards:

| Who | Result |
|---|---|
| Me | `Succeeded` |
| The other person, with the same code | **`Succeeded`** |

By the standard, a code should be valid only once. Below I show how to turn on the second factor, and how to close this hole.

## Use Cases

- Protecting the accounts of administrators.
- Asking for a new confirmation before a payment.
- Giving a way out to whoever lost their cell phone.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with [Identity](jwt-bearer-and-aspnet-core-identity) and a database.

### Turning it on for a user

```csharp
if (await userManager.GetAuthenticatorKeyAsync(user) is null)
    await userManager.ResetAuthenticatorKeyAsync(user);

var key = await userManager.GetAuthenticatorKeyAsync(user);
var uri = $"otpauth://totp/MyShop:{user.Email}?secret={key}&issuer=MyShop&digits=6";      // it becomes a QR code

// the user types the first code, to prove that it worked
if (await userManager.VerifyTwoFactorTokenAsync(user, TokenOptions.DefaultAuthenticatorProvider, code))
    await userManager.SetTwoFactorEnabledAsync(user, true);
```

.NET does not draw the QR code: use a library such as `Net.Codecrete.QrCodeGenerator`.

Remove spaces from what the person types. `123 456` was refused.

### The login has two steps

```csharp
var result = await signInManager.PasswordSignInAsync(name, password, isPersistent: false, lockoutOnFailure: true);

if (result.RequiresTwoFactor)
    result = await signInManager.TwoFactorAuthenticatorSignInAsync(code, isPersistent: false, rememberClient: false);
```

In real life they are two pages. Between them, the person is **not logged in**: the protected page answered 401.

### How long a code is valid

Clocks are not equal, so Identity accepts five codes: the current one, two before and two after. In practice, each one is valid for about two and a half minutes.

### The same code, twice

Nobody keeps the codes already used. This class does it:

```csharp
public class OneTimeAuthenticator(IMemoryCache cache) : AuthenticatorTokenProvider<IdentityUser>
{
    public override async Task<bool> ValidateAsync(string purpose, string token, UserManager<IdentityUser> manager, IdentityUser user)
    {
        if (!await base.ValidateAsync(purpose, token, manager, user)) return false;

        var used = $"totp:{user.Id}:{token}";
        if (cache.TryGetValue(used, out _)) return false;
        cache.Set(used, true, TimeSpan.FromMinutes(3));
        return true;
    }
}
```

```csharp
builder.Services.AddMemoryCache();
builder.Services.AddIdentity<IdentityUser, IdentityRole>()
    .AddEntityFrameworkStores<AppDbContext>()
    .AddDefaultTokenProviders()
    .AddTokenProvider<OneTimeAuthenticator>(TokenOptions.DefaultAuthenticatorProvider);
```

Now the second time gives `False`. With more than one server, exchange the memory for Redis or the database.

### Whoever lost the cell phone

```csharp
var codes = await userManager.GenerateNewTwoFactorRecoveryCodesAsync(user, 10);
```

They are ten codes, such as `MPYPC-7DP5M`. Show them only once, and ask the person to keep them. Each one is valid **only once**: on the second attempt, it gave `Failed`.

### Trying to guess

After 5 errors, the account is blocked for 5 minutes. Password and code are added together:

```text
3 wrong passwords     Failed
right password        RequiresTwoFactor
2 wrong codes         Failed, LockedOut
right code            LockedOut
```

It only works with `lockoutOnFailure: true`.

### "Remember this computer"

With `rememberClient: true`, the browser does not ask for the code for 14 days. For important actions, ask again. Identity writes down how the person entered:

| How they entered | `amr` | Route with the `mfa` policy |
|---|---|---|
| Password and code | `mfa` | 200 |
| Password, on a remembered computer | `pwd` | **403** |

```csharp
builder.Services.AddAuthorization(o => o.AddPolicy("mfa", p => p.RequireClaim("amr", "mfa")));
app.MapPost("/payments", () => "ok").RequireAuthorization("mfa");
```

### In the database, everything is readable

I opened the table: the key of the cell phone and the recovery codes are in plain text. Whoever steals the database generates the codes of everybody. If your risk is high, turn on `Stores.ProtectPersonalData` and encrypt with a [key of yours](cryptography-hashing-hmac-aes-gcm-and-password-hashing).

### Passkeys

Since .NET 10, Identity also accepts **passkeys**: the person enters with their fingerprint or face, without a password. It resists false sites, which the code does not.

## Trade-offs

- **The code can be stolen by a false site** that asks for it and uses it immediately. It is much better than only a password, but it is not perfect.
- **The blocking can be used against you**: whoever knows the name of the user can block the account by making mistakes on purpose.
- **Support will receive requests** from who lost everything. Decide before how to confirm who the person is.

## Documentation Links

- [Enable QR code generation for TOTP authenticator apps in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/identity-enable-qrcodes) (doc)
- [Enable QR code generation for TOTP authenticator apps in a Blazor Web App, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/security/qrcodes-for-authenticator-apps) (doc)
- [Multi-factor authentication in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/mfa) (doc)
- [Identity API endpoints (MapIdentityApi), Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/identity-api-authorization) (doc)
- [Enable WebAuthn passkeys in ASP.NET Core Identity, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/passkeys/) (doc)
- [Configure ASP.NET Core Identity (lockout and token options), Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/identity-configuration) (doc)
- [Policy-based authorization in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/policies) (doc)
- [RFC 6238, TOTP: Time-Based One-Time Password Algorithm, IETF](https://datatracker.ietf.org/doc/html/rfc6238) (doc)
- [RFC 9470, OAuth 2.0 Step Up Authentication Challenge Protocol, IETF](https://datatracker.ietf.org/doc/html/rfc9470) (doc)
- [RFC 8176, Authentication Method Reference Values, IETF](https://datatracker.ietf.org/doc/html/rfc8176) (doc)
- [Key Uri Format, Google Authenticator wiki](https://github.com/google/google-authenticator/wiki/Key-Uri-Format) (doc)
- [QrCodeGenerator for .NET, GitHub](https://github.com/manuelbl/QrCodeGenerator) (doc)
