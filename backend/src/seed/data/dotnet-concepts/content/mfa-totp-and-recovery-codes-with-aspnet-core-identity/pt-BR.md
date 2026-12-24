---
version: 1.1
updatedAt: 2026-12-24
title: "MFA com TOTP e Recovery Codes no ASP.NET Core Identity"
summary: "O código de seis dígitos que alguém leu por cima do seu ombro serve para entrar de novo. Como pôr um segundo fator no login com o ASP.NET Core Identity, e o que ele deixa para você fazer."
---
## Objective

Senhas vazam. Com um **segundo fator**, a senha sozinha não basta: é preciso também um código do celular, que muda a cada 30 segundos. Esse código se chama **TOTP**, e aplicativos como o Google Authenticator o geram.

O ASP.NET Core Identity já faz isso. Mas testei uma coisa: entrei com um código, e outra pessoa, em outro navegador, usou **o mesmo código** logo depois:

| Quem | Resultado |
|---|---|
| Eu | `Succeeded` |
| A outra pessoa, com o mesmo código | **`Succeeded`** |

Pelo padrão, um código deveria valer uma vez só. Abaixo mostro como ligar o segundo fator, e como fechar esse buraco.

## Use Cases

- Proteger as contas de administradores.
- Pedir uma nova confirmação antes de um pagamento.
- Dar uma saída a quem perdeu o celular.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com o [Identity](jwt-bearer-and-aspnet-core-identity) e um banco.

### Ligando para um usuário

```csharp
if (await userManager.GetAuthenticatorKeyAsync(user) is null)
    await userManager.ResetAuthenticatorKeyAsync(user);

var key = await userManager.GetAuthenticatorKeyAsync(user);
var uri = $"otpauth://totp/MyShop:{user.Email}?secret={key}&issuer=MyShop&digits=6";      // vira um QR code

// o usuário digita o primeiro código, para provar que funcionou
if (await userManager.VerifyTwoFactorTokenAsync(user, TokenOptions.DefaultAuthenticatorProvider, code))
    await userManager.SetTwoFactorEnabledAsync(user, true);
```

O .NET não desenha o QR code: use uma biblioteca como a `Net.Codecrete.QrCodeGenerator`.

Tire os espaços do que a pessoa digita. `123 456` foi recusado.

### O login tem dois passos

```csharp
var result = await signInManager.PasswordSignInAsync(name, password, isPersistent: false, lockoutOnFailure: true);

if (result.RequiresTwoFactor)
    result = await signInManager.TwoFactorAuthenticatorSignInAsync(code, isPersistent: false, rememberClient: false);
```

Na vida real são duas páginas. Entre elas, a pessoa **não está logada**: a página protegida respondeu 401.

### Quanto tempo um código vale

Relógios não são iguais, então o Identity aceita cinco códigos: o atual, dois antes e dois depois. Na prática, cada um vale cerca de dois minutos e meio.

### O mesmo código, duas vezes

Ninguém guarda os códigos já usados. Esta classe faz isso:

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

Agora a segunda vez dá `False`. Com mais de um servidor, troque a memória pelo Redis ou pelo banco.

### Quem perdeu o celular

```csharp
var codes = await userManager.GenerateNewTwoFactorRecoveryCodesAsync(user, 10);
```

São dez códigos, como `MPYPC-7DP5M`. Mostre-os uma vez só, e peça à pessoa que os guarde. Cada um vale **uma vez só**: na segunda tentativa, deu `Failed`.

### Tentando adivinhar

Depois de 5 erros, a conta fica bloqueada por 5 minutos. Senha e código somam juntos:

```text
3 senhas erradas      Failed
senha certa           RequiresTwoFactor
2 códigos errados     Failed, LockedOut
código certo          LockedOut
```

Só funciona com `lockoutOnFailure: true`.

### "Lembrar este computador"

Com `rememberClient: true`, o navegador não pede o código por 14 dias. Para ações importantes, peça de novo. O Identity anota como a pessoa entrou:

| Como entrou | `amr` | Rota com a política `mfa` |
|---|---|---|
| Senha e código | `mfa` | 200 |
| Senha, em um computador lembrado | `pwd` | **403** |

```csharp
builder.Services.AddAuthorization(o => o.AddPolicy("mfa", p => p.RequireClaim("amr", "mfa")));
app.MapPost("/payments", () => "ok").RequireAuthorization("mfa");
```

### No banco, tudo é legível

Abri a tabela: a chave do celular e os códigos de recuperação estão em texto puro. Quem rouba o banco gera os códigos de todo mundo. Se o seu risco é alto, ligue o `Stores.ProtectPersonalData` e criptografe com uma [chave sua](cryptography-hashing-hmac-aes-gcm-and-password-hashing).

### Passkeys

Desde o .NET 10, o Identity também aceita **passkeys**: a pessoa entra com a digital ou o rosto, sem senha. Isso resiste a sites falsos, e o código não.

## Trade-offs

- **O código pode ser roubado por um site falso** que o pede e o usa na hora. É muito melhor que só uma senha, mas não é perfeito.
- **O bloqueio pode ser usado contra você**: quem sabe o nome do usuário consegue bloquear a conta errando de propósito.
- **O suporte vai receber pedidos** de quem perdeu tudo. Decida antes como confirmar quem é a pessoa.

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
