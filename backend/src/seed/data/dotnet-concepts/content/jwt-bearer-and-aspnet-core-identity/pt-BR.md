---
version: 1.2
updatedAt: 2026-12-24
title: "Tokens JWT Bearer e ASP.NET Core Identity"
summary: "Um token venceu há dois minutos, e a API aceitou. O que o .NET confere em um JWT, por que o administrador não é reconhecido, e o que o logout não faz."
---
## Objective

Um **JWT** é um texto assinado que diz quem é a pessoa e até quando vale. Mandei vários para uma API, com a configuração padrão:

| Token | Resposta |
|---|---|
| Correto | 200 |
| Feito para outra API | 401 |
| De outro emissor | 401 |
| Com uma assinatura falsa | 401 |
| Vencido há 10 minutos | 401 |
| Vencido há **2 minutos** | **200** |

O último não é um bug: há uma tolerância de **5 minutos**, para o caso de os relógios estarem diferentes. Se o seu token vale 5 minutos, na prática vale 10.

Esta lição mostra como receber tokens em uma API, e o que usar se você precisa guardar os usuários.

## Use Cases

- Uma API chamada por um aplicativo ou por outro serviço.
- Usar o Entra ID, o Keycloak, o Auth0 ou parecidos.
- Um sistema pequeno, com a sua própria tabela de usuários.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### Recebendo tokens

```csharp
builder.Services.AddAuthentication().AddJwtBearer(o =>
{
    o.Authority = "https://login.example.com";     // quem emite; as chaves vêm de lá
    o.Audience = "orders-api";                     // para quem foi feito
    o.MapInboundClaims = false;
    o.TokenValidationParameters.NameClaimType = "name";
    o.TokenValidationParameters.RoleClaimType = "role";
    o.TokenValidationParameters.ClockSkew = TimeSpan.FromSeconds(30);
});
```

A sua API **não cria** tokens: só confere os que alguém emitiu. Se um token é recusado, o motivo vem no cabeçalho `WWW-Authenticate` da resposta:

```text
error="invalid_token", error_description="The issuer 'https://evil.example' is invalid"
```

### O administrador que não era reconhecido

O token tinha `"name": "Ana"` e `"role": "admin"`. Veja o que o código recebeu:

| Configuração | Nome | `sub` | `IsInRole("admin")` |
|---|---|---|---|
| Padrão | nulo | nulo | Sim |
| `MapInboundClaims = false` | nulo | `user-42` | **Não** |
| A de cima, completa | `Ana` | `user-42` | Sim |

Por padrão, o .NET troca os nomes dos campos por outros muito compridos, de um padrão antigo. Desligar isso devolve os nomes originais, mas aí você precisa dizer qual é o nome e qual é o papel. Faça as três coisas juntas.

### Uma tabela de usuários sua: Identity

Se você não tem um serviço de login, o **ASP.NET Core Identity** guarda os usuários e confere as senhas:

```csharp
builder.Services.AddDbContext<AppDb>(o => o.UseSqlite("Data Source=app.db"));
builder.Services.AddIdentityApiEndpoints<IdentityUser>().AddEntityFrameworkStores<AppDb>();

app.MapIdentityApi<IdentityUser>();       // /register, /login, /refresh...

public class AppDb(DbContextOptions<AppDb> o) : IdentityDbContext<IdentityUser>(o);
```

Ele vem com coisas boas prontas:

- A senha `123` foi recusada, com quatro motivos.
- Depois de várias senhas erradas, até a certa recebeu 401: `LockedOut`.

O token que ele dá **não é um JWT**. Só a sua aplicação o entende.

### O que o logout não faz

```text
login                            token
GET /me                          200
logout                           200
GET /me, com o mesmo token       200
```

Um token vale até vencer, e ninguém consegue tomá-lo de volta. O que existe:

- **Tokens curtos**, de 5 a 15 minutos. O padrão do Identity é **1 hora**.
- **Cortar a renovação**: `UpdateSecurityStampAsync(user)`. Depois dela, pedir um token novo deu 401, mas o antigo continuou até o fim.

### Onde guardar, no navegador?

Não no `localStorage`: qualquer script malicioso na página o lê. Para sites, use um [cookie](authentication-and-authorization-fundamentals) com `HttpOnly`, ou um servidor no meio que [guarda os tokens](openid-connect-entra-id-and-bff).

### Sem senha: passkeys

Desde o .NET 10, o Identity aceita passkeys: a pessoa entra com a digital ou o rosto. Isso resiste a sites falsos. As telas prontas só vêm no modelo do Blazor.

## Trade-offs

- **Serviço externo ou Identity?** O externo dá login entre vários sistemas e segundo fator, e custa dinheiro ou manutenção. O Identity basta para uma aplicação só.
- **Nunca invente o seu próprio jeito de emitir tokens** ou de guardar senhas.
- **Confira os pacotes de baixo.** Em dezembro de 2026, instalar o `JwtBearer` trazia um `Microsoft.Bcl.Cryptography` antigo, com uma falha conhecida. O build avisou com `NU1903`, e referenciar a versão nova direto no projeto resolveu.

## Documentation Links

- [Configure JWT bearer authentication in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/configure-jwt-bearer-authentication) (doc)
- [Use Identity to secure a Web API backend for SPAs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/identity-api-authorization) (doc)
- [Mapping, customizing, and transforming claims in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/claims) (doc)
- [Enable Web Authentication API (WebAuthn) passkeys, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/passkeys/) (doc)
- [Manage JSON Web Tokens in development with dotnet user-jwts, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/jwt-authn) (doc)
- [RFC 8725: JSON Web Token Best Current Practices, IETF](https://datatracker.ietf.org/doc/html/rfc8725) (doc)
