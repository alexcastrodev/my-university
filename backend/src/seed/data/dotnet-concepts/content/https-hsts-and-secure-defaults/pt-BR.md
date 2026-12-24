---
version: 1.1
updatedAt: 2026-12-24
title: "HTTPS, HSTS e Padrões Seguros"
summary: "O UseHttpsRedirection estava no código, e o site continuou respondendo em HTTP. Como forçar o HTTPS, o que o navegador lembra por 30 dias, e como um login pode mandar a pessoa para um site falso."
---
## Objective

A mesma aplicação, com `app.UseHttpsRedirection()`, chamada em HTTP:

| Situação | Resposta |
|---|---|
| Ela sabe a sua porta HTTPS | 307, "vá para https" |
| Ela não sabe | **200, em HTTP, sem criptografia** |

No segundo caso nada quebra. Há só uma linha no log:

```text
Failed to determine the https port for redirect.
```

Esta lição mostra como ter certeza de que o HTTPS está funcionando, e como não ajudar alguém que quer roubar senhas.

## Use Cases

- Mudar um site de HTTP para HTTPS.
- Voltar para a página certa depois do login, com segurança.
- Decidir o que uma API deve fazer com HTTP.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, olhando as respostas com `curl`.

### Dizendo qual é a porta

Se a própria aplicação escuta em HTTPS, ela descobre a porta. Se um [proxy](kestrel-iis-and-hosting-models) cuida do HTTPS, diga:

```bash
ASPNETCORE_HTTPS_PORT=443
```

Teste com `curl -i http://seu-site`. A resposta precisa ser `307` com `Location: https://...`.

### HSTS: o navegador lembra

O redirecionamento tem um buraco: a **primeira** requisição vai em HTTP, e alguém no mesmo Wi-Fi pode alterá-la. O HSTS diz ao navegador: "de agora em diante, só fale comigo em HTTPS".

```csharp
if (!app.Environment.IsDevelopment())
    app.UseHsts();
app.UseHttpsRedirection();
```

```text
strict-transport-security: max-age=2592000
```

São 30 dias, em segundos. Em `localhost` ele não é enviado, de propósito: atrapalharia os seus outros projetos. No meu teste, só apareceu quando usei outro nome de host.

**Cuidado: não há como desfazer.** Se o HTTPS quebrar, quem visitou o site não entra por 30 dias. Comece pequeno:

```csharp
builder.Services.AddHsts(o =>
{
    o.MaxAge = TimeSpan.FromHours(6);    // aumente quando tudo estiver bem
    o.IncludeSubDomains = false;         // true só se TODOS têm HTTPS
});
```

### O site falso depois do login

É comum o login receber a página para onde voltar:

```csharp
app.MapGet("/login-ok", (string returnUrl) => Results.Redirect(returnUrl));
```

```text
GET /login-ok?returnUrl=https://evil.com/phish
302  Location: https://evil.com/phish
```

A pessoa clica em um link do **seu** site, faz o login, e cai em uma cópia que pede a senha "de novo". Confira antes:

```csharp
app.MapGet("/login-ok", (string? returnUrl) =>
    RedirectHttpResult.IsLocalUrl(returnUrl)
        ? Results.LocalRedirect(returnUrl!)
        : Results.Redirect("/"));
```

| `returnUrl` | É local? |
|---|---|
| `/panel` | Sim |
| `https://evil.com` | Não |
| `//evil.com` | Não |
| `/\evil.com` | Não |

Não faça essa conferência à mão. Os dois últimos começam com `/`, e o navegador os leva para o outro site.

### E em uma API?

Não redirecione: o cliente pode já ter mandado a senha em HTTP. Escute só em HTTPS, ou responda 400. O HSTS também não ajuda, porque só os navegadores obedecem.

## Trade-offs

- **307 é o padrão, e 308 é permanente**: o navegador guarda o segundo. Só mude quando tiver certeza.
- **`Preload` é quase para sempre**: ele põe o seu site em uma lista que vem dentro dos navegadores. Sair dela leva meses.
- **O `IsLocalUrl` não diz se a pessoa pode ver aquela página.** A permissão é conferida na própria página.

## Documentation Links

- [Enforce HTTPS in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/enforcing-ssl) (doc)
- [What's new in ASP.NET Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
- [Configure ASP.NET Core to work with proxy servers and load balancers, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/proxy-load-balancer) (doc)
- [Prevent open redirect attacks in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/preventing-open-redirects) (doc)
- [HTTP Strict Transport Security Protocol, RFC 6797](https://www.rfc-editor.org/rfc/rfc6797) (doc)
