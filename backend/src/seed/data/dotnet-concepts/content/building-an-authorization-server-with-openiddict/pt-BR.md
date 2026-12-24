---
version: 1.2
updatedAt: 2026-12-24
title: "Construindo um Servidor de Autorização com OpenIddict"
summary: "O servidor deu o token, e a minha própria API o recusou com 401. Como criar um servidor que emite tokens com o OpenIddict, as duas surpresas do começo, e quando não fazer isso."
---
## Objective

Em outras lições, alguém emite os tokens (Entra, Keycloak, Google) e a sua aplicação só os confere. Nesta, **você** é o emissor.

Criei um servidor com a biblioteca **OpenIddict**, pedi um token a ele, e chamei a minha API. Tive duas surpresas:

| Configuração | A API respondeu |
|---|---|
| O padrão | **401** |
| Sem criptografia no token | 200, mas o `department` veio **vazio** |
| O mesmo, dizendo para onde o dado vai | 200, `department=sales` |

As duas têm motivo, e estão abaixo. Mas antes, a pergunta mais importante.

## Use Cases

- O seu produto dá acesso a parceiros, que criam programas que chamam a sua API.
- A empresa não pode usar um serviço de login de fora.
- Cuidar de um servidor desse tipo que já existe.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com o OpenIddict 7.10.1.

### Você precisa mesmo?

O OpenIddict faz o protocolo. **O resto é seu**: tela de login, recuperação de senha, segundo fator, usuários, troca de chaves.

| A sua situação | Escolha |
|---|---|
| Uma aplicação só, com os próprios usuários | [Identity com cookie](authentication-and-authorization-fundamentals) |
| A empresa já tem Entra ou Google | [Use-o](openid-connect-entra-id-and-bff) |
| Quero telas e administração prontas | Keycloak, no seu servidor |
| Preciso de controle total sobre os tokens | OpenIddict (grátis) ou Duende (pago para empresas maiores) |

### O servidor

```bash
dotnet add package OpenIddict.AspNetCore
dotnet add package OpenIddict.EntityFrameworkCore
```

```csharp
builder.Services.AddDbContext<DbContext>(o => { o.UseSqlite("Data Source=auth.db"); o.UseOpenIddict(); });

builder.Services.AddOpenIddict()
    .AddCore(o => o.UseEntityFrameworkCore().UseDbContext<DbContext>())
    .AddServer(o =>
    {
        o.SetTokenEndpointUris("connect/token");
        o.AllowClientCredentialsFlow();
        o.RegisterScopes("orders");
        o.AddEphemeralEncryptionKey().AddEphemeralSigningKey();      // só para estudar
        o.UseAspNetCore().EnableTokenEndpointPassthrough();
    });
```

Ele guarda tudo em quatro tabelas: aplicações, permissões dadas, escopos e tokens.

Quem pode pedir um token? Só quem você cadastra:

```csharp
await applications.CreateAsync(new OpenIddictApplicationDescriptor
{
    ClientId = "worker",
    ClientSecret = "worker-secret",
    Permissions =
    {
        Permissions.Endpoints.Token,
        Permissions.GrantTypes.ClientCredentials,
        Permissions.Prefixes.Scope + "orders"
    }
});
```

Cada aplicação pode fazer **só** o que está na lista:

| Tentativa | Resposta |
|---|---|
| Segredo errado | 401 `invalid_client` |
| Um escopo que não está na lista | 400 `invalid_scope` |
| Mandar usuário e senha | 400 `unsupported_grant_type` |

O endereço que emite o token é uma rota sua. O OpenIddict confere o pedido antes, e você diz o que vai dentro:

```csharp
app.MapPost("/connect/token", (HttpContext context) =>
{
    var request = context.GetOpenIddictServerRequest()!;
    var identity = new ClaimsIdentity(OpenIddictServerAspNetCoreDefaults.AuthenticationScheme);
    identity.AddClaim(new Claim(Claims.Subject, request.ClientId!));
    identity.AddClaim(new Claim("department", "sales"));
    identity.SetScopes(request.GetScopes());
    identity.SetResources("orders-api");
    identity.SetDestinations(claim => [Destinations.AccessToken]);

    return Results.SignIn(new ClaimsPrincipal(identity),
        authenticationScheme: OpenIddictServerAspNetCoreDefaults.AuthenticationScheme);
});
```

### Surpresa 1: o 401

Por padrão, o token é **criptografado**. Só o próprio servidor o lê. O `AddJwtBearer`, na API, não sabe abri-lo.

Há duas soluções:

- `o.DisableAccessTokenEncryption()`: ele vira um [JWT comum](jwt-bearer-and-aspnet-core-identity). É a mais simples. Qualquer um com o token na mão consegue ler o conteúdo, então não ponha segredos nele.
- Na API, trocar o `AddJwtBearer` pelo `OpenIddict.Validation`, que pergunta ao servidor.

### Surpresa 2: o dado que sumiu

Pus `department` na identidade, e ele não chegou. Não houve erro.

O OpenIddict só copia para o token o que tem um **destino**. É para evitar que um dado interno vaze sem você perceber. Esta é a linha que resolve:

```csharp
identity.SetDestinations(claim => [Destinations.AccessToken]);
```

Em código de verdade, decida claim por claim.

### Cancelando um token

Cancelei o token e chamei de novo:

| Quem confere | Depois de cancelar |
|---|---|
| O servidor | `"active": false` |
| A API com `AddJwtBearer` | **200, continua entrando** |

A API confere só a assinatura e a validade. Ela nunca pergunta ao servidor. Então use uma vida curta: o padrão é 1 hora, e você muda com `SetAccessTokenLifetime`.

### Antes da produção

- **Chaves.** As "ephemeral" somem quando o servidor reinicia, e todos os tokens param de valer. Use `AddSigningCertificate` e `AddEncryptionCertificate`, com certificados de um [cofre](secrets-and-managed-identities-key-vault-and-workload-identity).
- **Troca de chave.** Publique a nova junto com a antiga, espere os tokens antigos vencerem, e só então a retire.
- **Login de pessoas.** Use `AllowAuthorizationCodeFlow()` com `RequireProofKeyForCodeExchange()`. A tela de login é sua.
- **Limpeza.** Tokens vencidos ficam na tabela. O pacote `OpenIddict.Quartz` os apaga.
- **Pacote vulnerável.** Com as versões do teste, o build avisou `NU1903` por causa do `Microsoft.Bcl.Cryptography` 10.0.2. Acrescente uma referência direta a uma versão mais nova.

## Trade-offs

- **Ele é a porta de tudo.** Uma falha aqui abre todas as aplicações. Você precisa de alguém que acompanhe as atualizações.
- **Se ele cai, ninguém novo entra.** As APIs continuam aceitando os tokens já emitidos.
- **A biblioteca é grátis, o trabalho não**: conte as telas, o segundo fator e o suporte.

## Documentation Links

- [OpenIddict documentation](https://documentation.openiddict.com/) (doc)
- [Claim destinations, OpenIddict documentation](https://documentation.openiddict.com/configuration/claim-destinations) (doc)
- [Token formats, OpenIddict documentation](https://documentation.openiddict.com/configuration/token-formats) (doc)
- [Token storage, OpenIddict documentation](https://documentation.openiddict.com/configuration/token-storage) (doc)
- [Authorization storage, OpenIddict documentation](https://documentation.openiddict.com/configuration/authorization-storage) (doc)
- [Encryption and signing credentials, OpenIddict documentation](https://documentation.openiddict.com/configuration/encryption-and-signing-credentials) (doc)
- [openiddict-core, GitHub](https://github.com/openiddict/openiddict-core) (doc)
- [OpenIddict, NuGet Gallery](https://www.nuget.org/packages/OpenIddict) (doc)
- [GHSA-cxgj-hwwh-855g, OpenIddict security advisory](https://github.com/openiddict/openiddict-core/security/advisories/GHSA-cxgj-hwwh-855g) (doc)
- [Duende IdentityServer, Duende Software](https://duendesoftware.com/products/identityserver) (doc)
- [Duende pricing and licensing, Duende Software](https://duendesoftware.com/pricing) (doc)
- [RFC 6749: The OAuth 2.0 Authorization Framework, IETF](https://datatracker.ietf.org/doc/html/rfc6749) (doc)
- [RFC 7636: Proof Key for Code Exchange, IETF](https://datatracker.ietf.org/doc/html/rfc7636) (doc)
- [RFC 7009: OAuth 2.0 Token Revocation, IETF](https://datatracker.ietf.org/doc/html/rfc7009) (doc)
- [RFC 7662: OAuth 2.0 Token Introspection, IETF](https://datatracker.ietf.org/doc/html/rfc7662) (doc)
