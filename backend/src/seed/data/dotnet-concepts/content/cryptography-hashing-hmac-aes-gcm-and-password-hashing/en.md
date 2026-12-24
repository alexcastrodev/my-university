---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Somebody stole your table of users. How many passwords can they try per second, on only one core?

| How the password was kept | Attempts per second |
|---|---|
| SHA-256 | **3,100,000** |
| PBKDF2, with 600,000 rounds | **10** |

SHA-256 is not weak: it is **fast**, and here fast is a defect. Almost all the mistakes with cryptography are like this: a good tool, in the wrong job.

This lesson shows which one to use for each thing.

## Use Cases

- Keeping passwords.
- Checking whether a webhook really came from the partner.
- Encrypting a sensitive field in the database.
- Generating codes and keys.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, on Linux.

### Which one to use

| I want to | Use |
|---|---|
| Keep a password | `PasswordHasher` |
| Know whether a file changed by accident | `SHA256.HashData` |
| Know who sent the message | `HMACSHA256` |
| Hide a piece of data | `AesGcm` |
| Draw a code | `RandomNumberGenerator` |
| Protect a cookie or a link | [Data Protection](data-protection-key-ring-and-purposes) |

### Passwords

```csharp
var hasher = new PasswordHasher<User>();

user.PasswordHash = hasher.HashPassword(user, password);
var result = hasher.VerifyHashedPassword(user, user.PasswordHash, attempt);
```

It comes with ASP.NET Core. The same password gives a different text each time, because of a random piece called **salt**. So, two equal passwords do not look equal in the table.

The default is 100,000 rounds. OWASP recommends **220,000** for this algorithm:

```csharp
builder.Services.Configure<PasswordHasherOptions>(o => o.IterationCount = 220_000);
```

You can change it without fear: the old passwords continue working, and the answer comes as `SuccessRehashNeeded`, to say "write it again".

### Who sent this?

A webhook says `"amount": 100`. Anybody could have written it. With **HMAC**, the two sides have a secret key:

```csharp
byte[] expected = HMACSHA256.HashData(key, body);
bool valid = CryptographicOperations.FixedTimeEquals(expected, received);
```

I changed 100 to 900, and it became `False`. Without the key, nobody can calculate the new signature.

Two precautions:

- Do not use `==`: in an array it compares if they are the same object, and gave `False` even with the right content.
- Do not use `SequenceEqual`: it stops at the first difference, and the time tells the attacker how much they got right.

If the other side should only check, and never sign, use `ECDsa`, with a private and a public key.

### Hiding data

```csharp
byte[] nonce = RandomNumberGenerator.GetBytes(12);          // a new one for each message
byte[] encrypted = new byte[data.Length];
byte[] tag = new byte[16];

using var aes = new AesGcm(key, tagSizeInBytes: 16);         // 32 bytes, out of the code
aes.Encrypt(nonce, data, encrypted, tag, "user:42"u8);
// keep nonce + tag + encrypted together

aes.Decrypt(nonce, encrypted, tag, data, "user:42"u8);
```

It also detects changes. I changed **1 bit**, and it gave `AuthenticationTagMismatchException`.

The `"user:42"` at the end is not secret: it ties the data to the owner. When I tried to open it as `user:43`, it gave the same error. Thus nobody copies the field of a user to another.

**Never repeat the nonce with the same key.** It breaks the protection. Draw one each time.

### Drawing

```csharp
int code = RandomNumberGenerator.GetInt32(0, 1_000_000);
string key = RandomNumberGenerator.GetHexString(32);
```

Do not use `Random` for this. I created two with the seed 1234, and both gave 857019877. It is made to simulate, and not to be secret.

### Old code

If you find `new Rfc2898DeriveBytes(...)`, `RijndaelManaged`, `SHA1CryptoServiceProvider` or `MD5` protecting something, exchange it. The compiler warns about the first three, but **not about MD5**, which still serves to compare files.

## Trade-offs

- **A slow password costs you too.** 600,000 rounds took 98 ms of processor per login. [Limit the attempts](rate-limiting-and-request-timeouts), or somebody will knock the server down with false logins.
- **The key is the new problem.** Encrypting is easy, and keeping the key is difficult. Use a [vault](secrets-and-managed-identities-key-vault-and-workload-identity), and never the code.
- **It depends on the system.** The algorithms resistant to quantum computers worked in the .NET 11 image, and not in the .NET 10 one, which has an older OpenSSL. Ask with `IsSupported`.

## Documentation Links

- [Cross-platform cryptography in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/security/cross-platform-cryptography) (doc)
- [.NET cryptography model, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/security/cryptography-model) (doc)
- [Rfc2898DeriveBytes.Pbkdf2 Method, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.rfc2898derivebytes.pbkdf2?view=net-10.0) (doc)
- [AesGcm Class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.aesgcm?view=net-10.0) (doc)
- [Post-Quantum Cryptography in .NET, .NET Blog](https://devblogs.microsoft.com/dotnet/post-quantum-cryptography-in-dotnet/) (doc)
- [What's new in .NET 11 libraries: cryptography, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/libraries) (doc)
- [Aes.EncryptKeyWrap Method, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.aes.encryptkeywrap) (doc)
- [Hpke Class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.hpke) (doc)
- [Password Storage Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) (doc)
