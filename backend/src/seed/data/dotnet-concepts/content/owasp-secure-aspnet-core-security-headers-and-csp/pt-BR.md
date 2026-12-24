---
version: 1.1
updatedAt: 2026-12-24
title: "OWASP no ASP.NET Core: Security Headers e CSP"
summary: "Colei um script na busca de uma página, e o Chrome o rodou. Com um cabeçalho, ele parou, e a página continuou funcionando. O que ligar para um erro seu não virar uma invasão."
---
## Objective

Uma página mostra o que a pessoa buscou: "Resultados para **sapatos**". E se ela busca por `<script>...</script>`?

Fiz essa página com o erro de propósito, e a abri no Chrome, com proteções diferentes:

| Proteção | O script da página | O script do atacante |
|---|---|---|
| Nenhuma | rodou | **rodou** |
| CSP com `'unsafe-inline'` | rodou | **rodou** |
| CSP com nonce | rodou | bloqueado |
| Texto convertido antes de mostrar | rodou | bloqueado |

Esse ataque se chama **XSS**. Com ele, alguém consegue ler a página e agir em nome de quem está logado. A última linha é a correção de verdade. A **CSP** é o cinto de segurança: protege no dia em que você esquece.

## Use Cases

- Preparar uma aplicação para ir à produção.
- Responder a um relatório de segurança que pede cabeçalhos.
- Revisar código de olho nos erros mais comuns.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, e abri as páginas no Chrome.

### Os cabeçalhos

São instruções para o navegador. Ponha isto no começo do `Program.cs`:

```csharp
app.Use((context, next) =>
{
    var nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(16));
    context.Items["nonce"] = nonce;

    context.Response.OnStarting(() =>
    {
        var headers = context.Response.Headers;
        headers.XContentTypeOptions = "nosniff";
        headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
        headers.ContentSecurityPolicy = $"default-src 'self'; script-src 'self' 'nonce-{nonce}'; " +
            "object-src 'none'; base-uri 'self'; frame-ancestors 'none'";
        return Task.CompletedTask;
    });
    return next(context);
});
```

| Cabeçalho | O que faz |
|---|---|
| `X-Content-Type-Options: nosniff` | o navegador não adivinha que um texto é um script |
| `Referrer-Policy` | outros sites não veem o endereço completo, que pode ter dados |
| `Content-Security-Policy` | diz quais scripts podem rodar |
| `frame-ancestors 'none'` | ninguém põe a sua página dentro de outra |

O HTTPS tem o cabeçalho dele, o [HSTS](https-hsts-and-secure-defaults).

### O nonce

É um número aleatório, novo em cada resposta. Só rodam os scripts que o têm:

```html
<script nonce="@Context.Items["nonce"]">
    start();
</script>
```

O atacante não sabe o número, então o dele não roda. O ataque por `onerror="..."` em uma imagem também foi bloqueado.

Não resolva uma reclamação da CSP com `'unsafe-inline'`. Na tabela, foi igual a não ter nada.

### Por que o `OnStarting`?

Fiz uma página dar erro, e olhei os cabeçalhos do 500:

| Como escrevi | Apareceu no 500? |
|---|---|
| Direto, `Headers["X"] = ...` | **não** |
| Dentro do `OnStarting` | sim |

Quando há um erro, o ASP.NET Core apaga os cabeçalhos já escritos. O `OnStarting` escreve no último segundo.

### Ligando sem quebrar o site

Use primeiro o nome `Content-Security-Policy-Report-Only`. O navegador só avisa no console, e não bloqueia nada. Corrija o que aparecer, e então troque o nome.

### Os erros que nenhum cabeçalho resolve

**Colar texto no SQL.** Busquei os pedidos de `x' or 1=1 --`:

```csharp
db.Orders.FromSqlRaw("select * from Orders where Owner = '" + owner + "'");     // 2 pedidos, de todo mundo
db.Orders.FromSql($"select * from Orders where Owner = {owner}");               // 0
```

O compilador avisa do primeiro, com `EF1003`.

**Mostrar sem converter.** O Razor e o Blazor convertem sozinhos. O perigo está no `Html.Raw` e no `MarkupString`: nunca com texto de um usuário.

**Confiar no número do endereço.** O `/orders/2` é de quem está pedindo? Estar logado não basta. Filtre pelo dono:

```csharp
var order = await db.Orders.FirstOrDefaultAsync(o => o.Id == id && o.Owner == user.Identity!.Name);
```

Esse é o número 1 da lista da OWASP, os erros mais comuns da web.

**Aceitar mais campos do que deveria.** Se a rota recebe a entidade `User`, alguém manda `"isAdmin": true`. Receba um [tipo só com os campos permitidos](parameter-binding-and-endpoint-filters).

### O resto da lista

- **Pacotes**: `dotnet list package --vulnerable` mostra os que têm falha conhecida.
- **Senhas**: fora [do repositório](secrets-and-managed-identities-key-vault-and-workload-identity).
- **Tentativas demais**: [limite-as](rate-limiting-and-request-timeouts).
- **Erros**: nunca mostre os detalhes técnicos ao usuário.

## Trade-offs

- **A CSP dá trabalho** em um site com muitos scripts de fora, como anúncios. Para uma API que só responde JSON, ela muda quase nada.
- **Cache da página inteira e nonce não combinam**: todo mundo receberia o mesmo número.
- **Cabeçalhos não substituem correção.** Eles diminuem o estrago de um erro, e não o tiram.

## Lab

Neste lab você recebe uma API pequena com uma página que tem um script inline e dois endpoints de usuário. Nenhum security header está definido e o endpoint seguro ainda faz bind da entidade. Você escreve o middleware, liga ele e corrige o binding. Os testes usam `WebApplicationFactory` e comparam strings de headers e nonces, então não é preciso navegador. O lab usa `net10.0`. Sem Docker.

**O cenário**

O `Program.cs` serve `/` (HTML com um script inline), `/api/ping`, `/users/unsafe` (deixado vulnerável de propósito, para mostrar o buraco) e `/users/safe`. `SecurityHeadersMiddleware` é uma casca vazia com a constante `NonceKey`.

**O que você vai fazer, passo a passo**

1. **Gerar o nonce (TODO-00).** 16 bytes aleatórios, Base64, novo a cada requisição, guardado em `HttpContext.Items`.
2. **Definir os headers estáticos (TODO-01).** `nosniff`, `Referrer-Policy`, `Permissions-Policy`, dentro de `Response.OnStarting`.
3. **Definir a CSP (TODO-02).** Com o nonce, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'` e sem `unsafe-inline`.
4. **Ligar (TODO-03 e TODO-04).** Adicionar o middleware ao pipeline e colocar o nonce da requisição no script inline.
5. **Parar o overposting (TODO-05).** Fazer bind de `CreateUserRequest` em `/users/safe` e montar o `User` no servidor.

**Como saber que terminou**

`dotnet test` está verde. Você deve saber dizer por que a resposta 404 também leva os headers, por que duas requisições não podem compartilhar um nonce e por que o teste do endpoint inseguro continua passando depois de você corrigir o seguro.

## Documentation Links

- [OWASP Top 10:2025](https://top10.owasp.org/2025) (doc)
- [Enforce a Content Security Policy for ASP.NET Core Blazor, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/security/content-security-policy) (doc)
- [Content Security Policy (CSP), MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP) (doc)
- [NetEscapades.AspNetCore.SecurityHeaders, NuGet](https://www.nuget.org/packages/NetEscapades.AspNetCore.SecurityHeaders) (doc)
- [Safe storage of app secrets in development in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/app-secrets) (doc)
- [How to customize System.Text.Json: handle missing members, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/missing-members) (doc)
- [Mass Assignment Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Mass_Assignment_Cheat_Sheet.html) (doc)
