---
version: 1.1
updatedAt: 2026-12-24
title: "Autenticação Windows no .NET: Negotiate, Kerberos e LDAP"
summary: "A pessoa abre o site interno e já está dentro, sem digitar senha. Com um relógio seis minutos errado, ela recebe um 500. Como o login do Windows funciona no .NET, inclusive no Linux."
---
## Objective

Em muitas empresas, você liga o computador, digita a senha do Windows uma vez, e abre os sites internos sem outro login. Não é mágica: o navegador prova quem você é com um protocolo chamado **Kerberos**.

Pus uma aplicação .NET no Linux nesse esquema, e a abri em situações diferentes:

| Situação | Resposta |
|---|---|
| Pessoa já logada na rede | 200, `alice@EXAMPLE.TEST` |
| Pessoa não logada | 401 |
| Aberto pelo IP, e não pelo nome | 401 |
| Relógio 4 minutos errado | 200 |
| Relógio **6 minutos** errado | **500** |

Esta lição mostra como funciona, e o que olhar quando não funciona.

## Use Cases

- Um site interno de uma empresa com Active Directory.
- Uma aplicação antiga com login do Windows, que vai para o Linux.
- Descobrir por que o login pede senha sem parar.

## Deep Dive

Rodei este laboratório no .NET 10, em contêineres Linux, com um servidor Kerberos de verdade e um OpenLDAP. Não testei com um Active Directory de verdade.

### Como funciona

Pense em um parque de diversões:

1. De manhã, você mostra o documento na bilheteria, e ganha uma **pulseira** (o login do Windows).
2. Para cada brinquedo, você mostra a pulseira e ganha um **ingresso** dele.
3. O brinquedo confere o ingresso. Ele nunca vê o seu documento.

A bilheteria é o servidor do domínio. O brinquedo é o seu site. A sua senha **nunca** chega nele.

### O código

```bash
dotnet add package Microsoft.AspNetCore.Authentication.Negotiate
```

```csharp
builder.Services.AddAuthentication(NegotiateDefaults.AuthenticationScheme).AddNegotiate(o =>
    o.Events = new NegotiateEvents
    {
        OnAuthenticationFailed = context =>
        {
            var logger = context.HttpContext.RequestServices.GetRequiredService<ILogger<Program>>();
            logger.LogWarning(context.Exception, "Windows login failed");
            context.SkipHandler();                                    // responde 401, e não 500
            return Task.CompletedTask;
        }
    });
builder.Services.AddAuthorization();

app.MapGet("/me", (ClaimsPrincipal user) => user.Identity!.Name).RequireAuthorization();
```

Sem esse evento, qualquer problema do Kerberos vira um 500.

### O que o servidor precisa

- **Um nome cadastrado** no domínio, como `HTTP/portal.company.com`. Ele se chama **SPN**, e tem de ser igual ao endereço que a pessoa digita.
- **Um arquivo com a chave** do site, o *keytab*. No Linux, diga onde ele está:

```bash
KRB5_KTNAME=/secrets/portal.keytab dotnet Portal.dll
```

Esse arquivo vale tanto quanto uma senha.

### Quando não funciona

| O que você vê | Olhe |
|---|---|
| 401, e nada no log do servidor | o cliente: abriu pelo nome certo? está logado na rede? |
| 500, ou um aviso no log | o relógio, ou o keytab |
| Parou depois que alguém "gerou o keytab de novo" | a chave antiga foi cancelada: copie o arquivo novo |
| Funciona no navegador, e não no `HttpClient` | use HTTP/1.1: esse login não funciona em HTTP/2 |

O comando `klist`, no cliente, mostra os ingressos. Se o do seu site não está lá, o problema é antes do servidor.

### E os grupos da pessoa?

No Windows, eles vêm junto. No Linux, vem **só o nome**. Você precisa buscar os grupos no diretório, por **LDAP**.

Existe uma opção pronta, `EnableLdap`, mas tive surpresas ruins com ela: se o diretório está fora do ar ao iniciar, a aplicação não inicia; e depois de um reinício do diretório, a minha aplicação **morreu**.

Prefiro buscar eu mesmo, com o `System.DirectoryServices.Protocols`, em um [`IClaimsTransformation`](authentication-and-authorization-fundamentals), guardando o resultado por alguns minutos.

### Nunca cole o nome na busca

Um usuário chamado `*` acha todo mundo. Aconteceu no próprio pacote do .NET: em uma versão antiga, um usuário com um nome estranho recebia os grupos de outro. Foi corrigido (CVE-2026-47303), então atualize para a 10.0.13 ou mais nova.

No seu código, neutralize os caracteres especiais:

```csharp
static string Escape(string value) =>
    string.Concat(value.Select(c => "\\*()\0".Contains(c) ? $"\\{(int)c:x2}" : c.ToString()));

var filter = $"(&(objectClass=user)(sAMAccountName={Escape(name)}))";
```

### NTLM, o velho plano B

Quando o Kerberos não funciona, o Windows tenta o **NTLM**, que é muito mais fraco. Se alguém aparece como `COMPANY\alice` no lugar de `alice@COMPANY`, foi NTLM. No Linux ele nem funciona sem um pacote extra: não o instale.

## Trade-offs

- **Só funciona dentro da rede.** Para pessoas em casa ou no celular, use [OpenID Connect](openid-connect-entra-id-and-bff). Em um projeto novo, comece por ele.
- **Não existe botão "sair".** A pessoa entra de novo sozinha.
- **Depende de outro time**, que cuida do domínio. Fale com ele antes de prometer uma data.

## Documentation Links

- [Configure Windows Authentication in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/windowsauth) (doc)
- [NegotiateOptions Class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.authentication.negotiate.negotiateoptions) (doc)
- [LdapSettings Class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.authentication.negotiate.ldapsettings) (doc)
- [Negotiate handler source (v10.0.15), GitHub](https://github.com/dotnet/aspnetcore/tree/v10.0.15/src/Security/Authentication/Negotiate/src) (doc)
- [Negotiate: handle missing memberOf during LDAP claim resolution, issue 70090, GitHub](https://github.com/dotnet/aspnetcore/issues/70090) (doc)
- [CVE-2026-47303 advisory GHSA-2p3q-h3hg-jcqq, GitHub](https://github.com/advisories/GHSA-2p3q-h3hg-jcqq) (doc)
- [CVE-2026-47300 advisory GHSA-8prm-248r-h957, GitHub](https://github.com/advisories/GHSA-8prm-248r-h957) (doc)
- [CVE-2026-70179 advisory GHSA-vrrp-6v32-2p8g, GitHub](https://github.com/advisories/GHSA-vrrp-6v32-2p8g) (doc)
- [LdapConnection Class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.directoryservices.protocols.ldapconnection) (doc)
- [PageResultRequestControl Class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.directoryservices.protocols.pageresultrequestcontrol) (doc)
- [PrincipalContext Class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.directoryservices.accountmanagement.principalcontext) (doc)
- [HTTP.sys web server implementation in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/httpsys) (doc)
- [Host ASP.NET Core on Windows with IIS, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/iis/) (doc)
- [Kerberos constrained delegation overview, Microsoft Learn](https://learn.microsoft.com/en-us/windows-server/security/kerberos/kerberos-constrained-delegation-overview) (doc)
- [Keytabs and application servers, MIT Kerberos documentation](https://web.mit.edu/kerberos/krb5-1.20/doc/admin/appl_servers.html) (doc)
- [Size and time limits, OpenLDAP Administrator's Guide](https://www.openldap.org/doc/admin26/limits.html) (doc)
- [Using SASL, OpenLDAP Administrator's Guide](https://www.openldap.org/doc/admin26/sasl.html) (doc)
- [RFC 4559, SPNEGO-based Kerberos and NTLM HTTP Authentication](https://www.rfc-editor.org/rfc/rfc4559) (doc)
- [RFC 4515, LDAP String Representation of Search Filters](https://www.rfc-editor.org/rfc/rfc4515) (doc)
- [RFC 4513, LDAP Authentication Methods and Security Mechanisms](https://www.rfc-editor.org/rfc/rfc4513) (doc)
- [RFC 2696, LDAP Control Extension for Simple Paged Results](https://www.rfc-editor.org/rfc/rfc2696) (doc)
- [LDAP Injection Prevention Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/LDAP_Injection_Prevention_Cheat_Sheet.html) (doc)
