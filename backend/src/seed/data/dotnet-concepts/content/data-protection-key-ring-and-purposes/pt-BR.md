---
version: 1.1
updatedAt: 2026-12-24
title: "Data Protection: key ring e purposes"
summary: "Cada deploy deslogava todo mundo, e o log não dizia nada. O que são as chaves do Data Protection, onde elas ficam, e como mantê-las entre versões e entre servidores."
---
## Objective

Entrei na aplicação e guardei o cookie. Depois usei o mesmo cookie em outras situações:

| Situação | Resposta |
|---|---|
| O mesmo servidor | 200 |
| Um segundo servidor, com as próprias chaves | **401** |
| Um contêiner novo, depois de um deploy | **401** |
| Qualquer um deles, com as mesmas chaves | 200 |

O cookie de login é criptografado. As chaves são criadas sozinhas pelo ASP.NET Core, em uma pasta da máquina. Outra máquina, ou um contêiner novo, tem outras chaves e não consegue lê-lo.

Quem faz isso é o **Data Protection**. Você já o usa, mesmo sem saber: no cookie de login, no token dos formulários, e no [login por OpenID Connect](openid-connect-entra-id-and-bff).

## Use Cases

- Dois ou mais servidores atrás de um balanceador.
- Uma aplicação em contêiner.
- Mandar um link com prazo, que ninguém consegue alterar.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, no Linux.

### A solução

```csharp
builder.Services.AddDataProtection()
    .PersistKeysToFileSystem(new DirectoryInfo("/keys"))     // um volume
    .SetApplicationName("shop");
```

- **A pasta** precisa sobreviver ao deploy e ser a mesma para todos os servidores.
- **O nome** também. Com a mesma pasta e outro nome, a resposta foi 401.

Outros lugares para as chaves: o banco de dados (`PersistKeysToDbContext`), o Redis (se ele grava em disco) e o Azure Blob Storage.

### Como perceber o problema

Ele é silencioso. O log desse erro é `Information`, e o modelo do projeto o esconde. Os sinais:

- todo mundo é deslogado em cada deploy;
- o login "às vezes funciona", dependendo do servidor que responde;
- formulários dão 400.

Por padrão, as chaves ficam em `~/.aspnet/DataProtection-Keys`. Em um contêiner, essa pasta some junto com ele.

### Proteja as chaves

Abri o arquivo:

```xml
<expirationDate>2027-03-24T18:33:45Z</expirationDate>
<!-- Warning: the key below is in an unencrypted form. -->
<value>dLIdPgoXoINhwgWANx7h...</value>
```

Quem lê esse arquivo consegue criar um cookie de login de **qualquer usuário**. Então:

- restrinja quem lê a pasta;
- nunca a ponha no Git nem dentro da imagem;
- se possível, criptografe com `ProtectKeysWithCertificate` ou com o Azure Key Vault.

### As chaves mudam sozinhas

Cada uma vale 90 dias. A nova nasce antes, e as antigas ficam na pasta para ler o que é antigo. **Não apague chaves velhas.**

### Usando no seu código

Para um link que vale por pouco tempo:

```csharp
var protector = provider.CreateProtector("ResetPassword").ToTimeLimitedDataProtector();

string link = protector.Protect("user=ana", TimeSpan.FromHours(1));
string data = protector.Unprotect(link);
```

| Tentativa | Resultado |
|---|---|
| Dentro do prazo | `user=ana` |
| Depois do prazo | `CryptographicException` |
| Com um pedaço alterado | `CryptographicException` |
| Lido com outro nome (`"Invite"`) | `CryptographicException` |

O texto do `CreateProtector` é o **propósito**. Ele impede que um link feito para uma coisa seja usado em outra. Use um fixo para cada função.

## Trade-offs

- **Não serve para guardar dados por anos.** Se você perde a pasta, perde o que estava protegido. Para dados no banco, use [criptografia com uma chave sua](cryptography-hashing-hmac-aes-gcm-and-password-hashing).
- **O link com prazo pode ser usado várias vezes** até vencer. Para um uso só, anote no banco que ele já foi usado.
- **Aplicações que dividem as chaves dividem o risco**: se uma é invadida, os logins de todas estão em risco.

## Documentation Links

- [ASP.NET Core Data Protection overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/introduction?view=aspnetcore-10.0) (doc)
- [Configure ASP.NET Core Data Protection, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/configuration/overview?view=aspnetcore-10.0) (doc)
- [Data Protection key management and lifetime in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/configuration/default-settings?view=aspnetcore-10.0) (doc)
- [Key storage providers in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/implementation/key-storage-providers?view=aspnetcore-10.0) (doc)
- [Purpose strings in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/consumer-apis/purpose-strings?view=aspnetcore-10.0) (doc)
- [Limit the lifetime of protected payloads in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/consumer-apis/limited-lifetime-payloads?view=aspnetcore-10.0) (doc)
