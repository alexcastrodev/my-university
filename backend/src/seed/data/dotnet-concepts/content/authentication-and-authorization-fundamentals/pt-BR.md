---
version: 1.1
updatedAt: 2026-12-24
title: "Fundamentos de Autenticação e Autorização"
summary: "Uma rota nova ficou aberta para todo mundo, e ninguém percebeu. Como o ASP.NET Core sabe quem está chamando, como decide o que a pessoa pode fazer, e como fechar tudo por padrão."
---
## Objective

Alguém criou uma rota e esqueceu a proteção. Chamei-a sem login:

| Aplicação | Resposta |
|---|---|
| Comum | **200, com os dados** |
| Fechada por padrão | 401 |

A diferença é uma configuração só, que esta lição mostra. Antes dela, duas palavras que parecem iguais:

- **Autenticação**: quem é você?
- **Autorização**: você pode fazer isso?

## Use Cases

- Pedir login em uma API ou em um site.
- Deixar só administradores em algumas rotas.
- Deixar cada pessoa ver só o que é dela.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com login por cookie.

### Três pessoas, as mesmas rotas

A Ana é administradora, e o Bob não:

| Rota | Sem login | Bob | Ana |
|---|---|---|---|
| `/me` | 401 | 200 | 200 |
| `/admin` | 401 | **403** | 200 |
| `/doc/ana` | 401 | **403** | 200 |

- **401**: não sei quem você é. Faça login.
- **403**: sei quem você é, e você não pode.

### Montando

```csharp
builder.Services.AddAuthentication("cookie").AddCookie("cookie");
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("AdminOnly", p => p.RequireRole("admin"));

app.MapGet("/me", (ClaimsPrincipal user) => new { user.Identity!.Name }).RequireAuthorization();
app.MapGet("/admin", () => new { ok = true }).RequireAuthorization("AdminOnly");
```

O usuário é um `ClaimsPrincipal`: uma lista de informações sobre ele, chamadas **claims**, como o nome e o papel. No login, depois de conferir a senha:

```csharp
var claims = new List<Claim> { new(ClaimTypes.Name, "ana"), new(ClaimTypes.Role, "admin") };
await context.SignInAsync(new ClaimsPrincipal(new ClaimsIdentity(claims, "cookie")));
```

Não esqueça o segundo texto do `ClaimsIdentity`. Sem ele, a pessoa continua como não logada.

### Feche tudo por padrão

```csharp
builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

app.MapGet("/", () => "public").AllowAnonymous();
```

Agora, esquecer fecha, em vez de abrir. Marque com `AllowAnonymous()` o que é público: a página inicial, o login, o health check.

### Regras que dependem dos dados

"Só o dono pode ver o documento" não cabe em um atributo, porque você precisa saber de quem ele é:

```csharp
app.MapGet("/doc/{owner}", async Task<Results<Ok<string>, ForbidHttpResult>>
    (string owner, ClaimsPrincipal user, IAuthorizationService authz) =>
{
    var result = await authz.AuthorizeAsync(user, owner, new OwnerRequirement());
    return result.Succeeded ? TypedResults.Ok(owner) : TypedResults.Forbid();
}).RequireAuthorization();

public record OwnerRequirement : IAuthorizationRequirement;

public class OwnerHandler : AuthorizationHandler<OwnerRequirement, string>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context, OwnerRequirement requirement, string owner)
    {
        if (context.User.Identity?.Name == owner) context.Succeed(requirement);
        return Task.CompletedTask;                // sem o Succeed, é um não
    }
}

builder.Services.AddSingleton<IAuthorizationHandler, OwnerHandler>();
```

Não esqueça essa conferência: uma pessoa trocar o número na URL e ver os dados de outra é uma das falhas mais comuns em APIs.

### Cookie ou token?

| | Cookie | [Token (JWT)](jwt-bearer-and-aspnet-core-identity) |
|---|---|---|
| Quem manda | O navegador, sozinho | O seu código |
| Bom para | Sites | Aplicativos, outros serviços |
| Cuidado com | [CSRF](csrf-protection-antiforgery-tokens-and-fetch-metadata) | Onde guardar |

### Um redirecionamento no lugar do 401

Sem login, `/me` deu 401, mas uma rota que devolve texto simples deu **302**, para uma página de login. Desde o .NET 10, o que parece uma API recebe 401, e o resto é redirecionado. Para forçar: `.DisableCookieRedirect()`.

### A ordem importa

Pus o `UseAuthorization` antes do `UseAuthentication`. Compilou, rodou, e a **Ana recebeu 401 em tudo**, mesmo logada. Em um projeto comum, não chame nenhum dos dois: o ASP.NET Core os põe na ordem certa. A exceção é quando você usa [CORS](cors-for-spa-and-wasm-clients): aí escreva os três, com o `UseCors` primeiro.

## Trade-offs

- **Quem está logado continua logado.** Se você bloqueia uma conta, o cookie continua valendo até expirar.
- **O 403 confirma que a coisa existe.** Para um documento privado, um 404 conta menos.
- **Arquivos do site podem ficar fora da regra**, se são servidos [antes da autorização](static-files-and-mapstaticassets).

## Lab

Neste lab você recebe uma API em que os endpoints já existem, mas não há segurança nenhuma: todo endpoint protegido responde `500` porque nenhum serviço de autenticação ou autorização está registrado. O seu trabalho é ligar o esquema de cookie, uma fallback policy, policies por role, por claim e por requisito customizado, e uma checagem baseada em recurso. A ideia central é conseguir prever, para cada requisição, se ela recebe 200, 401, 403 ou um redirect, e explicar por quê.

**O cenário**

O endpoint `/login` assina qualquer um sem senha (só para demonstração, nunca deve ir para produção), para os testes criarem `ana` (role `admin`, departamento `sales`, 30 anos) e `bob` (16 anos) com um cookie de verdade. Sem Docker e sem provedor de identidade externo. Tudo vive em `Program.cs` e `Requirements.cs`.

- `/public`, `/fallback`, `/text`, `/text-401`, `/me`: endpoints para comparar anônimo, fallback policy e política padrão.
- `/admin`, `/sales`, `/adult`: endpoints para as policies nomeadas.
- `/doc/{owner}`: usa `IAuthorizationService` para checar se o usuário é o dono do documento.
- `Requirements.cs`: `MinimumAgeRequirement` com o `MinimumAgeHandler`, e `OwnerRequirement` com o `OwnerHandler` (baseado em recurso).

O `/fallback` não tem metadados de propósito: só a fallback policy pode protegê-lo.

**O que você vai fazer, passo a passo**

1. **Registrar os serviços (TODO-00 e TODO-01).** Registre a autenticação com o esquema de cookie como padrão e registre `MinimumAgeHandler` e `OwnerHandler` como `IAuthorizationHandler` singleton.
2. **Fechar tudo por padrão (TODO-02).** Use `AddAuthorizationBuilder` e defina uma fallback policy que exige usuário autenticado, para que um endpoint sem metadado de autorização continue fechado.
3. **Criar as policies nomeadas (TODO-03).** `AdminOnly` (role `admin`), `Sales` (claim `department` igual a `sales`) e `Adult` (um `MinimumAgeRequirement` de 18).
4. **Assinar com uma identidade autenticada (TODO-04).** Em `/login`, uma identidade só conta como autenticada se tiver um tipo de autenticação. Crie-a com o nome do esquema de cookie e faça o sign-in do principal.
5. **Abrir e fechar endpoints (TODO-05, TODO-06 e TODO-07).** Deixe `/public` anônimo, exija usuário autenticado (a política padrão, sem nome) em `/text` e `/me`, e faça `/text-401` exigir autenticação mas responder 401 em vez de redirecionar para a tela de login.
6. **Anexar as policies (TODO-08).** Proteja `/admin`, `/sales` e `/adult` com a policy de mesmo nome.
7. **Escrever os handlers (TODO-09 e TODO-10).** `MinimumAgeHandler` lê a claim `age` e chama `context.Succeed(requirement)` quando ela é um número maior ou igual a `requirement.Age`; senão não faz nada (um requisito não atendido vira 403). `OwnerHandler` tem sucesso só quando o `Identity.Name` do usuário é igual ao recurso (o dono do documento).

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir olhar para qualquer endpoint e dizer 200, 401, 403 ou redirect, e explicar a diferença entre autenticação (quem é você) e autorização (o que pode fazer). Repare quais endpoints redirecionam para `/Account/Login` e quais respondem 401, e por quê, e por que um usuário sem a claim `age` recebe 403 em `/adult`.

**Desafios opcionais**

- **TODO-11:** adicione `/admin-redirect`, protegido por `AdminOnly`, que continua redirecionando um anônimo para o login mesmo devolvendo JSON (`AllowCookieRedirect`).
- **TODO-12:** nos testes, troque o esquema de cookie por um esquema de teste que autentica a partir de um header `X-Test-User` (`ConfigureTestServices`), para um teste não precisar chamar `/login`.

**Pré-requisitos:** Minimal APIs básicos, ordem dos middlewares (lab do pipeline) e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. No estado inicial os endpoints protegidos respondem 500 e os testes falham, com cada TODO marcado em comentário em `Program.cs` e `Requirements.cs`.

## Documentation Links

- [Overview of ASP.NET Core Authentication, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/) (doc)
- [Policy-based authorization in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/policies) (doc)
- [Authentication and authorization in minimal APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/security) (doc)
- [Resource-based authorization in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/resource-based) (doc)
- [Use cookie authentication without ASP.NET Core Identity, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/cookie) (doc)
- [Cookie login redirects are disabled for known API endpoints, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/breaking-changes/10/cookie-authentication-api-endpoints) (doc)
