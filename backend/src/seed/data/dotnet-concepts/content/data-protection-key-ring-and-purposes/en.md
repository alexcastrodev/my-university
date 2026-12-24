---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I entered the application and kept the cookie. Then I used the same cookie in other situations:

| Situation | Answer |
|---|---|
| The same server | 200 |
| A second server, with its own keys | **401** |
| A new container, after a deploy | **401** |
| Any of them, with the same keys | 200 |

The login cookie is encrypted. The keys are created alone by ASP.NET Core, in a folder of the machine. Another machine, or a new container, has other keys and cannot read it.

The one who does this is **Data Protection**. You already use it, even without knowing: in the login cookie, in the token of the forms, and in the [login by OpenID Connect](openid-connect-entra-id-and-bff).

## Use Cases

- Two or more servers behind a load balancer.
- An application in a container.
- Sending a link with a deadline, that nobody can change.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, on Linux.

### The solution

```csharp
builder.Services.AddDataProtection()
    .PersistKeysToFileSystem(new DirectoryInfo("/keys"))     // a volume
    .SetApplicationName("shop");
```

- **The folder** needs to survive the deploy and be the same for all the servers.
- **The name** too. With the same folder and another name, the answer was 401.

Other places for the keys: the database (`PersistKeysToDbContext`), Redis (if it saves to disk) and Azure Blob Storage.

### How to notice the problem

It is silent. The log of this error is `Information`, and the template hides it. The signs:

- everybody is logged out in each deploy;
- the login "sometimes works", depending on the server that answers;
- forms give 400.

By default, the keys are in `~/.aspnet/DataProtection-Keys`. In a container, this folder disappears with it.

### Protect the keys

I opened the file:

```xml
<expirationDate>2027-03-24T18:33:45Z</expirationDate>
<!-- Warning: the key below is in an unencrypted form. -->
<value>dLIdPgoXoINhwgWANx7h...</value>
```

Whoever reads this file can create a login cookie of **any user**. So:

- restrict who reads the folder;
- never put it in Git nor inside the image;
- if possible, encrypt it with `ProtectKeysWithCertificate` or with Azure Key Vault.

### The keys change alone

Each one is valid for 90 days. The new one is born before, and the old ones stay in the folder to read what is old. **Do not erase old keys.**

### Using it in your code

For a link that is valid for a short time:

```csharp
var protector = provider.CreateProtector("ResetPassword").ToTimeLimitedDataProtector();

string link = protector.Protect("user=ana", TimeSpan.FromHours(1));
string data = protector.Unprotect(link);
```

| Attempt | Result |
|---|---|
| Within the deadline | `user=ana` |
| After the deadline | `CryptographicException` |
| With one piece changed | `CryptographicException` |
| Read with another name (`"Invite"`) | `CryptographicException` |

The text of `CreateProtector` is the **purpose**. It prevents a link made for one thing from being used in another. Use a fixed one for each function.

## Trade-offs

- **It is not for keeping data for years.** If you lose the folder, you lose what was protected. For data in the database, use [encryption with a key of yours](cryptography-hashing-hmac-aes-gcm-and-password-hashing).
- **The link with a deadline can be used many times** until it expires. For only one use, write in the database that it was already used.
- **Applications that share the keys share the risk**: if one is invaded, the logins of all are at risk.

## Documentation Links

- [ASP.NET Core Data Protection overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/introduction?view=aspnetcore-10.0) (doc)
- [Configure ASP.NET Core Data Protection, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/configuration/overview?view=aspnetcore-10.0) (doc)
- [Data Protection key management and lifetime in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/configuration/default-settings?view=aspnetcore-10.0) (doc)
- [Key storage providers in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/implementation/key-storage-providers?view=aspnetcore-10.0) (doc)
- [Purpose strings in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/consumer-apis/purpose-strings?view=aspnetcore-10.0) (doc)
- [Limit the lifetime of protected payloads in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/consumer-apis/limited-lifetime-payloads?view=aspnetcore-10.0) (doc)
