---
version: 1.2
updatedAt: 2026-12-24
title: "Criptografia: hashing, HMAC, AES-GCM e hash de senhas"
summary: "Três milhões de tentativas por segundo, contra dez. Por que SHA-256 não serve para senhas, e qual ferramenta do .NET usar para guardar, assinar, criptografar e sortear."
---
## Objective

Alguém roubou a sua tabela de usuários. Quantas senhas consegue tentar por segundo, em um núcleo só?

| Como a senha foi guardada | Tentativas por segundo |
|---|---|
| SHA-256 | **3.100.000** |
| PBKDF2, com 600.000 rodadas | **10** |

O SHA-256 não é fraco: é **rápido**, e aqui rápido é um defeito. Quase todos os erros com criptografia são assim: uma boa ferramenta, no trabalho errado.

Esta lição mostra qual usar para cada coisa.

## Use Cases

- Guardar senhas.
- Conferir se um webhook veio mesmo do parceiro.
- Criptografar um campo sensível no banco.
- Gerar códigos e chaves.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, no Linux.

### Qual usar

| Quero | Use |
|---|---|
| Guardar uma senha | `PasswordHasher` |
| Saber se um arquivo mudou por acidente | `SHA256.HashData` |
| Saber quem mandou a mensagem | `HMACSHA256` |
| Esconder um dado | `AesGcm` |
| Sortear um código | `RandomNumberGenerator` |
| Proteger um cookie ou um link | [Data Protection](data-protection-key-ring-and-purposes) |

### Senhas

```csharp
var hasher = new PasswordHasher<User>();

user.PasswordHash = hasher.HashPassword(user, password);
var result = hasher.VerifyHashedPassword(user, user.PasswordHash, attempt);
```

Ele vem com o ASP.NET Core. A mesma senha dá um texto diferente a cada vez, por causa de um pedaço aleatório chamado **salt**. Assim, duas senhas iguais não parecem iguais na tabela.

O padrão são 100.000 rodadas. A OWASP recomenda **220.000** para esse algoritmo:

```csharp
builder.Services.Configure<PasswordHasherOptions>(o => o.IterationCount = 220_000);
```

Pode mudar sem medo: as senhas antigas continuam funcionando, e a resposta vem como `SuccessRehashNeeded`, para dizer "grave de novo".

### Quem mandou isto?

Um webhook diz `"amount": 100`. Qualquer um poderia ter escrito. Com o **HMAC**, os dois lados têm uma chave secreta:

```csharp
byte[] expected = HMACSHA256.HashData(key, body);
bool valid = CryptographicOperations.FixedTimeEquals(expected, received);
```

Mudei 100 para 900, e virou `False`. Sem a chave, ninguém consegue calcular a assinatura nova.

Dois cuidados:

- Não use `==`: em um array ele compara se são o mesmo objeto, e deu `False` mesmo com o conteúdo certo.
- Não use `SequenceEqual`: ele para na primeira diferença, e o tempo conta ao atacante o quanto ele acertou.

Se o outro lado deve só conferir, e nunca assinar, use `ECDsa`, com uma chave privada e uma pública.

### Escondendo dados

```csharp
byte[] nonce = RandomNumberGenerator.GetBytes(12);          // um novo para cada mensagem
byte[] encrypted = new byte[data.Length];
byte[] tag = new byte[16];

using var aes = new AesGcm(key, tagSizeInBytes: 16);         // 32 bytes, fora do código
aes.Encrypt(nonce, data, encrypted, tag, "user:42"u8);
// guarde nonce + tag + encrypted juntos

aes.Decrypt(nonce, encrypted, tag, data, "user:42"u8);
```

Ele também detecta alterações. Mudei **1 bit**, e deu `AuthenticationTagMismatchException`.

O `"user:42"` no fim não é segredo: ele amarra o dado ao dono. Quando tentei abrir como `user:43`, deu o mesmo erro. Assim ninguém copia o campo de um usuário para outro.

**Nunca repita o nonce com a mesma chave.** Isso quebra a proteção. Sorteie um a cada vez.

### Sorteando

```csharp
int code = RandomNumberGenerator.GetInt32(0, 1_000_000);
string key = RandomNumberGenerator.GetHexString(32);
```

Não use `Random` para isso. Criei dois com a semente 1234, e os dois deram 857019877. Ele é feito para simular, e não para ser secreto.

### Código antigo

Se você achar `new Rfc2898DeriveBytes(...)`, `RijndaelManaged`, `SHA1CryptoServiceProvider` ou `MD5` protegendo algo, troque. O compilador avisa dos três primeiros, mas **não do MD5**, que ainda serve para comparar arquivos.

## Trade-offs

- **Uma senha lenta custa para você também.** 600.000 rodadas levaram 98 ms de processador por login. [Limite as tentativas](rate-limiting-and-request-timeouts), ou alguém vai derrubar o servidor com logins falsos.
- **A chave é o novo problema.** Criptografar é fácil, e guardar a chave é difícil. Use um [cofre](secrets-and-managed-identities-key-vault-and-workload-identity), e nunca o código.
- **Depende do sistema.** Os algoritmos resistentes a computadores quânticos funcionaram na imagem do .NET 11, e não na do .NET 10, que tem um OpenSSL mais antigo. Pergunte com `IsSupported`.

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
