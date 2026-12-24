---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In many companies, you turn on the computer, type the password of Windows once, and open the internal sites without another login. It is not magic: the browser proves who you are with a protocol called **Kerberos**.

I put a .NET application on Linux in this scheme, and opened it in different situations:

| Situation | Answer |
|---|---|
| Person already logged in to the network | 200, `alice@EXAMPLE.TEST` |
| Person not logged in | 401 |
| Opened by the IP, and not by the name | 401 |
| Clock 4 minutes wrong | 200 |
| Clock **6 minutes** wrong | **500** |

This lesson shows how it works, and what to look at when it does not.

## Use Cases

- An internal site of a company with Active Directory.
- An old application with Windows login, which will move to Linux.
- Discovering why the login asks for a password without stopping.

## Deep Dive

I ran this lab on .NET 10, in Linux containers, with a real Kerberos server and an OpenLDAP. I did not test it with a real Active Directory.

### How it works

Think of an amusement park:

1. In the morning, you show your document at the box office, and gain a **wristband** (the Windows login).
2. For each ride, you show the wristband and gain a **ticket** for it.
3. The ride checks the ticket. It never sees your document.

The box office is the domain server. The ride is your site. Your password **never** arrives at it.

### The code

```bash
dotnet add package Microsoft.AspNetCore.Authentication.Negotiate
```

```csharp
builder.Services.AddAuthentication(NegotiateDefaults.AuthenticationScheme).AddNegotiate(o =>
    o.Events = new NegotiateEvents
    {
        OnAuthenticationFailed = context =>
        {
            var logger = context.HttpContext.RequestServices.GetRequiredService<ILogger<Program>>();
            logger.LogWarning(context.Exception, "Windows login failed");
            context.SkipHandler();                                    // answers 401, and not 500
            return Task.CompletedTask;
        }
    });
builder.Services.AddAuthorization();

app.MapGet("/me", (ClaimsPrincipal user) => user.Identity!.Name).RequireAuthorization();
```

Without that event, any Kerberos problem becomes a 500.

### What the server needs

- **A name registered** in the domain, such as `HTTP/portal.company.com`. It is called an **SPN**, and has to be equal to the address the person types.
- **A file with the key** of the site, the *keytab*. On Linux, say where it is:

```bash
KRB5_KTNAME=/secrets/portal.keytab dotnet Portal.dll
```

This file is as valuable as a password.

### When it does not work

| What you see | Look at |
|---|---|
| 401, and nothing in the log of the server | the client: did it open by the right name? is it logged in to the network? |
| 500, or a warning in the log | the clock, or the keytab |
| It stopped after somebody "generated the keytab again" | the old key was cancelled: copy the new file |
| It works in the browser, and not in `HttpClient` | use HTTP/1.1: this login does not work on HTTP/2 |

The `klist` command, on the client, shows the tickets. If the one for your site is not there, the problem is before the server.

### And the groups of the person?

On Windows, they come together. On Linux, **only the name** comes. You need to look for the groups in the directory, by **LDAP**.

There is an option ready, `EnableLdap`, but I had bad surprises with it: if the directory is out when starting, the application does not start; and after a restart of the directory, my application **died**.

I prefer to look for them by myself, with `System.DirectoryServices.Protocols`, in an [`IClaimsTransformation`](authentication-and-authorization-fundamentals), keeping the result for some minutes.

### Never paste the name in the search

A user called `*` finds everybody. It happened in the .NET package itself: in an old version, a user with a strange name received the groups of another. It was fixed (CVE-2026-47303), so update to 10.0.13 or newer.

In your code, neutralize the special characters:

```csharp
static string Escape(string value) =>
    string.Concat(value.Select(c => "\\*()\0".Contains(c) ? $"\\{(int)c:x2}" : c.ToString()));

var filter = $"(&(objectClass=user)(sAMAccountName={Escape(name)}))";
```

### NTLM, the old plan B

When Kerberos does not work, Windows tries **NTLM**, which is much weaker. If somebody appears as `COMPANY\alice` in the place of `alice@COMPANY`, it was NTLM. On Linux it does not even work without an extra package: do not install it.

## Trade-offs

- **It only works inside the network.** For people at home or with a cell phone, use [OpenID Connect](openid-connect-entra-id-and-bff). For a new project, begin with it.
- **There is no "log out" button.** The person enters again alone.
- **It depends on another team**, which takes care of the domain. Talk to them before promising a date.

## Documentation Links

- [Configure Windows Authentication in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/windowsauth) (doc)
- [NegotiateOptions Class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.authentication.negotiate.negotiateoptions) (doc)
- [LdapSettings Class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.authentication.negotiate.ldapsettings) (doc)
- [Negotiate handler source (v10.0.15), GitHub](https://github.com/dotnet/aspnetcore/tree/v10.0.15/src/Security/Authentication/Negotiate/src) (doc)
- [Negotiate: handle missing memberOf during LDAP claim resolution, issue 70090, GitHub](https://github.com/dotnet/aspnetcore/issues/70090) (doc)
- [CVE-2026-47303 advisory GHSA-2p3q-h3hg-jcqq, GitHub](https://github.com/advisories/GHSA-2p3q-h3hg-jcqq) (doc)
- [CVE-2026-47300 advisory GHSA-8prm-248r-h957, GitHub](https://github.com/advisories/GHSA-8prm-248r-h957) (doc)
- [CVE-2026-70179 advisory GHSA-vrrp-6v32-2p8g, GitHub](https://github.com/advisories/GHSA-vrrp-6v32-2p8g) (doc)
- [LdapConnection Class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.directoryservices.protocols.ldapconnection) (doc)
- [PageResultRequestControl Class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.directoryservices.protocols.pageresultrequestcontrol) (doc)
- [PrincipalContext Class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.directoryservices.accountmanagement.principalcontext) (doc)
- [HTTP.sys web server implementation in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/httpsys) (doc)
- [Host ASP.NET Core on Windows with IIS, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/iis/) (doc)
- [Kerberos constrained delegation overview, Microsoft Learn](https://learn.microsoft.com/en-us/windows-server/security/kerberos/kerberos-constrained-delegation-overview) (doc)
- [Keytabs and application servers, MIT Kerberos documentation](https://web.mit.edu/kerberos/krb5-1.20/doc/admin/appl_servers.html) (doc)
- [Size and time limits, OpenLDAP Administrator's Guide](https://www.openldap.org/doc/admin26/limits.html) (doc)
- [Using SASL, OpenLDAP Administrator's Guide](https://www.openldap.org/doc/admin26/sasl.html) (doc)
- [RFC 4559, SPNEGO-based Kerberos and NTLM HTTP Authentication](https://www.rfc-editor.org/rfc/rfc4559) (doc)
- [RFC 4515, LDAP String Representation of Search Filters](https://www.rfc-editor.org/rfc/rfc4515) (doc)
- [RFC 4513, LDAP Authentication Methods and Security Mechanisms](https://www.rfc-editor.org/rfc/rfc4513) (doc)
- [RFC 2696, LDAP Control Extension for Simple Paged Results](https://www.rfc-editor.org/rfc/rfc2696) (doc)
- [LDAP Injection Prevention Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/LDAP_Injection_Prevention_Cheat_Sheet.html) (doc)
