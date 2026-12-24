---
version: 1.1
updatedAt: 2026-12-24
title: "OpenID Connect, Entra ID e o padrão BFF"
summary: "O login funcionava na minha máquina, e em produção o provedor recusou: a aplicação mandou um endereço interno. Como entrar com a conta da empresa, passo a passo, e onde guardar os tokens."
---
## Objective

"Entrar com o Google", "entrar com a conta da empresa": a pessoa digita a senha em **outro** site, e volta ao seu já identificada. Esse padrão se chama **OpenID Connect** (OIDC).

Pus a minha aplicação atrás de um proxy, e perguntei a ela para onde a pessoa deveria voltar:

| Configuração | Endereço mandado |
|---|---|
| Só `UseForwardedHeaders()` | `http://127.0.0.1:5655/signin-oidc` |
| As três linhas, na ordem | `https://shop.com/signin-oidc` |

Com o primeiro, o provedor recusa: ele só aceita endereços que você cadastrou. A solução está abaixo. Antes, como o login funciona.

## Use Cases

- Funcionários entrando com a conta da empresa (Microsoft Entra ID).
- Usar o Keycloak, o Auth0 ou o Google em vez de guardar senhas.
- Um front-end em Angular ou React que chama APIs protegidas.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com um pequeno provedor escrito para o teste. Não usei um Entra de verdade: o que é só dele veio da documentação.

### Montando

```bash
dotnet add package Microsoft.AspNetCore.Authentication.OpenIdConnect
```

```csharp
builder.Services.AddAuthentication(o =>
{
    o.DefaultScheme = "cookie";
    o.DefaultChallengeScheme = "oidc";
})
.AddCookie("cookie")
.AddOpenIdConnect("oidc", o =>
{
    o.Authority = "https://login.example.com";
    o.ClientId = "shop";
    o.ClientSecret = builder.Configuration["Oidc:Secret"];
    o.ResponseType = "code";                                 // o padrão é outro, mais antigo
    o.MapInboundClaims = false;
    o.TokenValidationParameters.NameClaimType = "name";
});
builder.Services.AddAuthorization();
```

São duas peças: o **OIDC** faz o login uma vez, e o **cookie** lembra a pessoa depois.

### O que acontece no login

```text
1. GET /me                     302, para o provedor
2. A pessoa digita a senha lá
3. POST /signin-oidc           o navegador traz de volta um código
4. O seu servidor troca o código por tokens, sem o navegador
5. 302 /me                     com um cookie
```

No passo 4, o seu servidor prova que foi ele quem começou, com um segredo chamado **PKCE**. Quem rouba só o código não consegue fazer nada com ele.

Depois disso, fiz mais 6 requisições, e o provedor não recebeu **nenhuma**. O cookie basta.

### Atrás de um proxy

O ASP.NET Core acrescenta a autenticação sozinho, e a põe **antes** do seu código. Então o login rodou antes de ele ler os cabeçalhos do proxy. Escreva as três linhas:

```csharp
app.UseForwardedHeaders();
app.UseAuthentication();
app.UseAuthorization();
```

Ou ligue a variável `ASPNETCORE_FORWARDEDHEADERS_ENABLED=true`, que põe no lugar certo. Veja também [em quem confiar](kestrel-iis-and-hosting-models).

### Os dois erros mais comuns

| Mensagem | Motivo |
|---|---|
| `Correlation failed.` | O cookie do começo do login não voltou: demorou mais de 15 minutos, ou o endereço mudou |
| `Unable to unprotect the message.State.` | Você tem dois servidores, e cada um tem a sua própria chave |

Repeti o segundo: com chaves separadas, 500. Com [chaves compartilhadas](data-protection-key-ring-and-purposes), funcionou.

### Sair tem duas partes

```csharp
app.MapPost("/logout", () => Results.SignOut(
    new AuthenticationProperties { RedirectUri = "/" }, ["cookie", "oidc"]));
```

Se você apaga só o cookie, a pessoa continua logada no provedor, e o próximo clique entra sem pedir senha. Em um computador compartilhado, isso é um problema.

### Chamando uma API pelo usuário

Com `o.SaveTokens = true`, os tokens ficam dentro do cookie, criptografados. Ele cresceu de 1.371 para **5.700** caracteres, mandados em cada requisição.

Para um front-end em JavaScript, não dê o token a ele. Deixe o seu servidor chamar a API:

```csharp
app.MapGet("/bff/orders", async (HttpContext context, IHttpClientFactory factory) =>
{
    var request = new HttpRequestMessage(HttpMethod.Get, "https://api.example.com/orders");
    request.Headers.Authorization = new("Bearer", await context.GetTokenAsync("access_token"));

    var response = await factory.CreateClient().SendAsync(request);
    return Results.Text(await response.Content.ReadAsStringAsync(), statusCode: (int)response.StatusCode);
}).RequireAuthorization();
```

Esse padrão é o **BFF** (*backend for frontend*). Um script malicioso na página não acha nenhum token para roubar. Como o login é por cookie, proteja as rotas que mudam dados [contra CSRF](csrf-protection-antiforgery-tokens-and-fetch-metadata).

### Microsoft Entra ID

Você pode usar o mesmo código de cima, com `https://login.microsoftonline.com/<tenant>/v2.0`. O pacote `Microsoft.Identity.Web` facilita, principalmente nas APIs:

```csharp
builder.Services.AddAuthentication().AddMicrosoftIdentityWebApi(builder.Configuration.GetSection("AzureAd"));

app.MapGet("/orders", () => "...").RequireAuthorization().RequireScope("access_as_user");
```

No token, `scp` é o que a aplicação pode fazer **por um usuário**, e `roles` é o que alguém pode fazer sozinho.

Para identificar a pessoa no seu banco, use o `oid` com o `tid`. O e-mail pode mudar, e o `sub` é diferente em cada aplicação.

## Trade-offs

- **Você depende do provedor.** Se ele cai, ninguém novo entra.
- **O token dentro do cookie vence, e ninguém o renova por você.** Para sessões longas, use o `Microsoft.Identity.Web` ou renove no seu código.
- **Não escreva esse protocolo à mão.** Cada passo tem uma conferência fácil de esquecer.

## Documentation Links

- [Configure OpenID Connect Web (UI) authentication in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/configure-oidc-web-authentication?view=aspnetcore-10.0) (doc)
- [Quickstart: Protect an ASP.NET Core Web API, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msidweb/getting-started/quickstart-webapi) (doc)
- [Implement authorization in web APIs with Microsoft.Identity.Web, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msidweb/authentication/authorization) (doc)
- [Call downstream APIs from web apps, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msidweb/call-downstream-apis/from-web-apps) (doc)
- [Access tokens in the Microsoft identity platform, Microsoft Learn](https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens) (doc)
- [RFC 10017: OAuth 2.0 for Browser-Based Applications, IETF](https://datatracker.ietf.org/doc/html/rfc10017) (doc)
