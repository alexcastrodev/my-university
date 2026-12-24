---
version: 1.1
updatedAt: 2026-12-24
title: "Proteção contra CSRF: Tokens Antiforgery e Fetch Metadata"
summary: "Você abre uma página, e ela faz uma transferência no seu banco. Como esse ataque usa o seu cookie, o que o .NET 11 já bloqueia sozinho, e o que você precisa ligar no .NET 10."
---
## Objective

Você está logado no banco, e abre outro site. Ele tem isto:

```html
<!-- on evil.example -->
<form action="https://bank.example/transfer" method="post">
  <input type="hidden" name="to" value="eva">
</form>
<script>document.forms[0].submit()</script>
```

O navegador manda o formulário **com o seu cookie do banco**. Para o servidor, foi você. Esse ataque se chama **CSRF**.

Mandei essa mesma requisição para uma aplicação nova, com uma rota que recebe um formulário:

| | Formulário do próprio site | Formulário de outro site |
|---|---|---|
| .NET 11, sem configurar nada | 200 | **400, bloqueado** |
| .NET 10, sem configurar nada | **500** | 500 |
| Os dois, com `UseAntiforgery()` e o token | 200 | 400 |

## Use Cases

- Qualquer aplicação com login por cookie e formulários.
- Entender um 400 ou um 500 que apareceu em um formulário.
- Receber um webhook de um serviço de pagamento.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1. Escrevi os cabeçalhos à mão, como um navegador mandaria.

### Duas proteções

**1. O cabeçalho do navegador** (.NET 11, ligada sozinha). O navegador diz de onde veio a requisição, no `Sec-Fetch-Site`, e a página não consegue mentir:

| `Sec-Fetch-Site` | Resposta |
|---|---|
| `same-origin`: o próprio site | 200 |
| `cross-site`: outro site | 400 |
| `same-site`: um subdomínio, como `blog.shop.com` | 400 |
| Sem o cabeçalho: `curl`, um aplicativo | 200 |

O último é de propósito: o ataque precisa de um navegador.

**2. O token** (todas as versões). A sua página recebe um segredo em um campo escondido. O outro site consegue mandar o seu cookie, mas não consegue ler o campo.

```csharp
builder.Services.AddAntiforgery();
var app = builder.Build();
app.UseAntiforgery();
```

O Razor Pages, o MVC e o Blazor põem o campo no formulário sozinhos. Com JavaScript, peça o token:

```csharp
app.MapGet("/token", (HttpContext context, IAntiforgery antiforgery) =>
    antiforgery.GetAndStoreTokens(context).RequestToken);
```

E mande no cabeçalho `RequestVerificationToken`.

Se você tem as duas, o token decide: sem ele, até o próprio site recebeu 400.

### O 500 do .NET 10

Uma minimal API com `[FromForm]` **exige** proteção. No .NET 10, se você não chama `UseAntiforgery()`, ela nem roda. É bom: melhor um erro que um buraco.

### E uma API com JSON?

A requisição com JSON, de outro site, recebeu **200**. É um buraco? Normalmente não: para mandar JSON, o navegador [pede permissão antes](cors-for-spa-and-wasm-clients), e a sua API nega. Quando tentei disfarçar o JSON de texto simples, que não precisa de permissão, a resposta foi 415.

Vira um buraco se você:

- libera qualquer origem no CORS, com cookies;
- muda dados em um `GET`.

Se o login é por um token no cabeçalho, e não por cookie, esse ataque não existe.

### Recebendo de outro site de propósito

Um serviço de pagamento vai mandar um formulário para você, e não tem o seu token:

```csharp
app.MapPost("/webhook", ([FromForm] string eventName) => "ok").DisableAntiforgery();
```

Agora qualquer site pode chamá-la. Então, confira uma [assinatura](cryptography-hashing-hmac-aes-gcm-and-password-hashing) antes de acreditar.

## Trade-offs

- **Não desligue para o formulário funcionar.** Um 400 quase sempre é um token faltando, ou [chaves diferentes](data-protection-key-ring-and-purposes) entre servidores.
- **O `SameSite=Lax` no cookie ajuda**, e é o padrão do cookie de login. Mas não protege contra outro subdomínio seu.
- **Não protege contra um script dentro da sua página** (XSS): ele lê o token como a sua página lê.

## Lab

Neste lab você recebe uma API em que os endpoints de formulário existem, mas sem nenhuma ligação: nem serviços de antiforgery, nem política de CORS, nem endpoint de token, nem exclusão para o webhook. Você liga tudo isso e lê cada código de status como o veredito de um mecanismo específico. Os testes fazem o papel do navegador adicionando cabeçalhos `Sec-Fetch-Site` e `Origin` pelo `WebApplicationFactory`, então não é preciso navegador. O lab usa `net11.0` e precisa do SDK 11. Sem Docker.

**O cenário**

O `Program.cs` tem `/transfer` (um formulário), `/webhook` (um formulário postado por um provedor de pagamento, protegido por um segredo compartilhado), `/partner-transfer` (um formulário postado por um site parceiro de confiança), `/api/transfer` (JSON) e `/token`. Uma chave de configuração, `Csrf:UseTokens`, deixa um único app mostrar as duas fases: só a checagem automática e depois o token como veredito final.

**O que você vai fazer, passo a passo**

1. **Registrar os serviços (TODO-00 e TODO-01).** `AddAntiforgery()` e uma política de CORS `partner` para `https://partner.example` com `AllowCredentials()`.
2. **Ligar o pipeline (TODO-02 e TODO-03).** `UseCors()` e `UseAntiforgery()` só quando `Csrf:UseTokens` for true.
3. **Emitir um token (TODO-04).** Em `/token` chame `GetAndStoreTokens` e responda o nome do campo e o request token.
4. **Abrir as duas exceções (TODO-05 e TODO-06).** `.DisableAntiforgery()` em `/webhook` e `.RequireCors("partner")` em `/partner-transfer`.

**Como saber que terminou**

`dotnet test` fica verde. Para cada teste você deve saber dizer se o 400, o 200 ou o 401 veio da checagem automática, do token, do CORS ou do segredo do webhook, e por que `/api/transfer` dá 200 em todas as fases. Repare que um token válido passa mesmo quando os cabeçalhos dizem `cross-site`.

## Documentation Links

- [Prevent Cross-Site Request Forgery (XSRF/CSRF) attacks in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/anti-request-forgery) (doc)
- [Blazor SSR defers antiforgery validation to middleware, breaking change, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/breaking-changes/11/blazor-server-side-rendering-deferred-cross-site-request-forgery-protection) (doc)
- [Enable Cross-Origin Requests (CORS) in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/cors) (doc)
- [Sec-Fetch-Site, MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-Fetch-Site) (doc)
- [Fetch Metadata Request Headers, W3C](https://www.w3.org/TR/fetch-metadata/) (doc)
- [Cross-Site Request Forgery Prevention Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) (doc)
