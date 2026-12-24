---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You sold your system to a large company. It asks: "our employees will enter with the company login, by **SAML**".

SAML is an older relative of [OpenID Connect](openid-connect-entra-id-and-bff), from 2005. The idea is the same: the person enters on the company site, and it sends you a signed document that says who they are. The document is an XML.

In my lab, I took a real document, from Alice, and put a second person inside it, false: "bob, administrator". Then I checked it in two ways:

| Who checked | Result |
|---|---|
| A simple code: "is there a valid signature? then I read the first person" | **bob, administrator** |
| The library | refused |

The signature was true, but it was of the **other** part of the document. This is the first lesson: never check SAML by hand.

## Use Cases

- A corporate customer that requires login by its own system.
- A government or university, where SAML is still the standard.
- Reviewing an integration that already exists.

## Deep Dive

I ran this lab on .NET 10, with a real Keycloak 26.8 in the place of the company.

### Before beginning, ask

"Does your system also offer OpenID Connect?" Entra, Okta and Keycloak offer both. If the answer is yes, prefer it: it is simpler and comes in .NET.

If you will have many SAML customers, another way out is to put Keycloak in the middle: it talks SAML with them, and OpenID Connect with you.

### Choose a library

ASP.NET Core does not come with SAML. In November 2026:

| Library | License | Situation |
|---|---|---|
| `Sustainsys.Saml2.AspNetCore2` | MIT | ready to use, but it only receives security fixes |
| `ITfoxtec.Identity.Saml2` | BSD | very active, but you write the routes |

Both received security fixes in that month. Subscribe to the warnings of the one you choose.

### The code

```csharp
builder.Services.AddAuthentication(o =>
{
    o.DefaultScheme = CookieAuthenticationDefaults.AuthenticationScheme;
    o.DefaultChallengeScheme = Saml2Defaults.Scheme;
    o.DefaultForbidScheme = CookieAuthenticationDefaults.AuthenticationScheme;
})
.AddCookie()
.AddSaml2(o =>
{
    o.SPOptions.EntityId = new EntityId("https://shop.com/Saml2");
    o.SPOptions.ReturnUrl = new Uri("https://shop.com/");
    o.SPOptions.TokenValidationParametersTemplate.ClockSkew = TimeSpan.FromSeconds(30);

    o.IdentityProviders.Add(new IdentityProvider(
        new EntityId("https://login.customer.com/realms/main"), o.SPOptions)
    {
        MetadataLocation = "https://login.customer.com/realms/main/protocol/saml/descriptor",
        LoadMetadata = true
    });
});
```

You exchange two addresses with the company:

- **yours**, `https://shop.com/Saml2`, which describes your application;
- **theirs**, the `MetadataLocation`, which brings the public key.

### What the library refuses

I altered real answers and sent them:

| What I did | Result |
|---|---|
| Nothing | accepted |
| Changed the name or the permission | refused |
| Removed the signatures | refused |
| Put a false person in the middle | refused |
| Signed with another key | refused |
| Used an answer made for another site | refused |
| Sent the same answer twice | refused |
| The same answer, after **restarting** my application | **accepted** |

The last one is a hole: the list of answers already used stays in memory. With more than one server, or with frequent deploys, keep it in the database or in Redis, by `TokenReplayCache`.

### The five extra minutes

The document said that it was valid for 10 seconds. It was accepted for **more than 300**. The reason: the library forgives clocks up to 5 minutes different. The `ClockSkew` in the code reduces this to 30 seconds.

### Two surprises

- **A 500 in the place of the 403.** Somebody without permission opened the administration page and received an error. The line `DefaultForbidScheme` solves it.
- **Too many permissions.** Keycloak sent 7 roles, and only 1 was mine. Copy only the ones you know, or somebody can gain access by a name that coincides.

### What will go wrong first

**The certificate of the company expires**, and nobody enters any more. Read it always by the address (`LoadMetadata`), and not from a copied file, and write down the date.

## Trade-offs

- **Each customer is a different configuration.** Leave this in the database and in a screen, and not in the code.
- **Logging out of everything at the same time almost never works well.** Give priority to a short session in your application.
- **Entering starting from the company portal** needs `AllowUnsolicitedAuthnResponse`, which removes a protection. Turn it on only for whoever asks.

## Documentation Links

- [Authentication handlers in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/) (doc)
- [Use cookie authentication without ASP.NET Core Identity, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/cookie) (doc)
- [WS-Federation authentication in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/ws-federation) (doc)
- [ASP.NET Core Data Protection overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/introduction) (doc)
- [ASP.NET Core handler, Sustainsys.Saml2 documentation](https://saml2.sustainsys.com/en/v2/asp.net-core.html) (doc)
- [Configuration in code, Sustainsys.Saml2 documentation](https://saml2.sustainsys.com/en/v2/code-configuration.html) (doc)
- [Sustainsys.Saml2 repository, README and SECURITY.md, GitHub](https://github.com/Sustainsys/Saml2) (doc)
- [Sustainsys.Saml2 security advisories, GitHub](https://github.com/Sustainsys/Saml2/security/advisories) (doc)
- [ITfoxtec.Identity.Saml2 repository, GitHub](https://github.com/ITfoxtec/ITfoxtec.Identity.Saml2) (doc)
- [SAML 2.0 in IdentityServer, Duende documentation](https://docs.duendesoftware.com/identityserver/saml/) (doc)
- [SAML 2.0 external provider, Duende documentation](https://docs.duendesoftware.com/identityserver/ui/login/saml-provider/) (doc)
- [SAML Security Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/SAML_Security_Cheat_Sheet.html) (doc)
- [Assertions and Protocols for SAML V2.0, OASIS](https://docs.oasis-open.org/security/saml/v2.0/saml-core-2.0-os.pdf) (doc)
- [Bindings for SAML V2.0, OASIS](https://docs.oasis-open.org/security/saml/v2.0/saml-bindings-2.0-os.pdf) (doc)
- [Profiles for SAML V2.0, OASIS](https://docs.oasis-open.org/security/saml/v2.0/saml-profiles-2.0-os.pdf) (doc)
- [Metadata for SAML V2.0, OASIS](https://docs.oasis-open.org/security/saml/v2.0/saml-metadata-2.0-os.pdf) (doc)
- [XML Signature Syntax and Processing Version 1.1, W3C](https://www.w3.org/TR/xmldsig-core1/) (doc)
- [Server Administration Guide, Keycloak](https://www.keycloak.org/docs/latest/server_admin/index.html) (doc)
- [SAML protocol reference, Microsoft Entra ID, Microsoft Learn](https://learn.microsoft.com/en-us/entra/identity-platform/saml-protocol-reference) (doc)
