---
version: 1.3
updatedAt: 2026-12-24
title: "Kestrel, IIS e Modelos de Hospedagem"
summary: "Atrás de um proxy, o site redirecionava para HTTPS para sempre. O que é o Kestrel, o que muda quando há um nginx ou um IIS na frente dele, e como não acreditar em um IP falso."
---
## Objective

Uma aplicação ASP.NET Core já vem com o próprio servidor web, chamado **Kestrel**. Em produção, é comum haver outro na frente, como o nginx: um **proxy**, que recebe o HTTPS e passa a requisição adiante.

Simulei isso, com um cliente que já estava em HTTPS:

| Configuração | O que a aplicação acha | Resposta |
|---|---|---|
| Nada especial | `http`, vindo do IP do proxy | **307: "vá para HTTPS"**, para sempre |
| Conhecendo o proxy | `https`, vindo do IP do cliente | 200 |

O cliente vai para HTTPS, o proxy passa adiante em HTTP, a aplicação manda para HTTPS de novo... É um laço sem fim.

Esta lição mostra como corrigir, e os limites que já vêm prontos.

## Use Cases

- Pôr uma aplicação atrás do nginx, de um balanceador ou do Kubernetes.
- Descobrir por que todas as requisições parecem vir do mesmo IP.
- Aceitar arquivos grandes.

## Deep Dive

Rodei tudo no Linux, com .NET 10.0.16 e 11.0.1. A parte do IIS vem da documentação.

### Preciso de um proxy?

| Situação | Use |
|---|---|
| Uma aplicação só, na rede interna | Só o Kestrel |
| Muitos sites na mesma porta 443, ou certificados que se renovam sozinhos | Um proxy na frente |
| Kubernetes ou nuvem | Já existe um na sua frente |

O Kestrel pode ficar direto na internet. A escolha é de conveniência.

### Dizendo quem é o proxy

O proxy manda a verdade em dois cabeçalhos: `X-Forwarded-For` (o IP) e `X-Forwarded-Proto` (o protocolo). Por padrão, a aplicação os ignora. Ligue:

```csharp
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.KnownProxies.Clear();
    o.KnownIPNetworks.Clear();
    o.KnownProxies.Add(IPAddress.Parse("10.0.0.5"));   // o IP do SEU proxy
});

var app = builder.Build();
app.UseForwardedHeaders();                             // antes de tudo
app.UseAuthentication();                               // estas duas, se há login
app.UseAuthorization();
```

Sem as duas últimas linhas, o ASP.NET Core acrescenta a autenticação sozinho, e a põe **antes** da primeira. O login usaria então o endereço interno, como `http://127.0.0.1:5000`.

### Por que o `Clear`?

Qualquer pessoa pode mandar esses cabeçalhos e inventar um IP. Por isso existe uma lista de em quem confiar. Mandei cabeçalhos falsos:

| Configuração | Da própria máquina | De fora |
|---|---|---|
| Lista padrão | **Acreditou** | Ignorou |
| `Add` do meu proxy, sem `Clear` | **Acreditou** | Só no proxy |
| `Clear` e `Add` | Ignorou | Só no proxy |

A lista já vem com a máquina local dentro, e o `Add` não a tira.

Existe um atalho: `ASPNETCORE_FORWARDEDHEADERS_ENABLED=true`. Ele acredita em **todo mundo**. Use só se ninguém consegue chegar à aplicação sem passar pelo proxy, como é comum no Kubernetes.

### Limites

O corpo de uma requisição pode ter até 30.000.000 de bytes. Mandei um byte a mais:

```text
HTTP/1.1 413 Payload Too Large
```

Para mudar só uma rota, use `[RequestSizeLimit(100_000_000)]`. E lembre que o proxy tem o limite dele: no nginx é 1 MB. O **menor** ganha, e nesse caso o seu log não mostra nada.

### HTTP/2 precisa de HTTPS

| Endereço | Protocolo usado |
|---|---|
| `http://...:5280` | HTTP/1.1. Forçar HTTP/2 falhou |
| `https://...:5281` | HTTP/2 |

### Com o IIS, no Windows

Há dois jeitos. No padrão (*in-process*), a sua aplicação roda **dentro** do IIS, e o Kestrel não é usado: o que você escreveu em `ConfigureKestrel` não tem efeito. No outro (*out-of-process*), o IIS é um proxy, como o nginx.

## Trade-offs

- **Um proxy é mais uma coisa para configurar**, com os próprios limites e os próprios logs.
- **Confiar demais é uma falha de segurança**: se você bloqueia por IP, um IP falso passa.
- **O .NET 11 é mais rígido com cabeçalhos antigos**, como `Keep-Alive` em HTTP/2. Segundo a [documentação](https://learn.microsoft.com/en-us/aspnet/core/breaking-changes/11/kestrel-strict-protocol-compliance), ele recusa a requisição. Não testei.

## Documentation Links

- [Kestrel web server in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/kestrel) (doc)
- [Configure ASP.NET Core to work with proxy servers and load balancers, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/proxy-load-balancer) (doc)
- [In-process hosting with IIS and ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/iis/in-process-hosting) (doc)
- [What's new in ASP.NET Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
