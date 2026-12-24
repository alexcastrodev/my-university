---
version: 1.1
updatedAt: 2026-12-24
title: "SAML 2.0 Single Sign-On no ASP.NET Core"
summary: "A assinatura era válida, e mesmo assim o documento dizia que a pessoa era a administradora, o que era mentira. O que é SAML, como aceitar o login de uma empresa cliente, e por que não conferi-lo à mão."
---
## Objective

Você vendeu o seu sistema para uma empresa grande. Ela pede: "os nossos funcionários vão entrar com o login da empresa, por **SAML**".

O SAML é um parente mais velho do [OpenID Connect](openid-connect-entra-id-and-bff), de 2005. A ideia é a mesma: a pessoa entra no site da empresa, e ele manda para você um documento assinado que diz quem ela é. O documento é um XML.

No meu laboratório, peguei um documento de verdade, da Alice, e pus uma segunda pessoa dentro dele, falsa: "bob, administrador". Depois conferi de dois jeitos:

| Quem conferiu | Resultado |
|---|---|
| Um código simples: "tem uma assinatura válida? então leio a primeira pessoa" | **bob, administrador** |
| A biblioteca | recusou |

A assinatura era verdadeira, mas era da **outra** parte do documento. Esta é a primeira lição: nunca confira SAML à mão.

## Use Cases

- Um cliente corporativo que exige login pelo sistema dele.
- Um governo ou universidade, onde o SAML ainda é o padrão.
- Revisar uma integração que já existe.

## Deep Dive

Rodei este laboratório no .NET 10, com um Keycloak 26.8 de verdade no lugar da empresa.

### Antes de começar, pergunte

"O sistema de vocês também oferece OpenID Connect?" O Entra, o Okta e o Keycloak oferecem os dois. Se a resposta é sim, prefira-o: é mais simples e vem no .NET.

Se você vai ter muitos clientes com SAML, outra saída é pôr o Keycloak no meio: ele fala SAML com eles, e OpenID Connect com você.

### Escolha uma biblioteca

O ASP.NET Core não vem com SAML. Em novembro de 2026:

| Biblioteca | Licença | Situação |
|---|---|---|
| `Sustainsys.Saml2.AspNetCore2` | MIT | pronta para usar, mas só recebe correções de segurança |
| `ITfoxtec.Identity.Saml2` | BSD | muito ativa, mas você escreve as rotas |

As duas receberam correções de segurança naquele mês. Assine os avisos da que você escolher.

### O código

```csharp
builder.Services.AddAuthentication(o =>
{
    o.DefaultScheme = CookieAuthenticationDefaults.AuthenticationScheme;
    o.DefaultChallengeScheme = Saml2Defaults.Scheme;
    o.DefaultForbidScheme = CookieAuthenticationDefaults.AuthenticationScheme;
})
.AddCookie()
.AddSaml2(o =>
{
    o.SPOptions.EntityId = new EntityId("https://shop.com/Saml2");
    o.SPOptions.ReturnUrl = new Uri("https://shop.com/");
    o.SPOptions.TokenValidationParametersTemplate.ClockSkew = TimeSpan.FromSeconds(30);

    o.IdentityProviders.Add(new IdentityProvider(
        new EntityId("https://login.customer.com/realms/main"), o.SPOptions)
    {
        MetadataLocation = "https://login.customer.com/realms/main/protocol/saml/descriptor",
        LoadMetadata = true
    });
});
```

Você troca dois endereços com a empresa:

- **o seu**, `https://shop.com/Saml2`, que descreve a sua aplicação;
- **o dela**, o `MetadataLocation`, que traz a chave pública.

### O que a biblioteca recusa

Alterei respostas de verdade e as mandei:

| O que fiz | Resultado |
|---|---|
| Nada | aceita |
| Mudei o nome ou a permissão | recusada |
| Tirei as assinaturas | recusada |
| Pus uma pessoa falsa no meio | recusada |
| Assinei com outra chave | recusada |
| Usei uma resposta feita para outro site | recusada |
| Mandei a mesma resposta duas vezes | recusada |
| A mesma resposta, depois de **reiniciar** a minha aplicação | **aceita** |

A última é um buraco: a lista de respostas já usadas fica na memória. Com mais de um servidor, ou com deploys frequentes, guarde-a no banco ou no Redis, pelo `TokenReplayCache`.

### Os cinco minutos a mais

O documento dizia que valia 10 segundos. Ele foi aceito por **mais de 300**. O motivo: a biblioteca perdoa relógios com até 5 minutos de diferença. O `ClockSkew` do código reduz isso para 30 segundos.

### Duas surpresas

- **Um 500 no lugar do 403.** Alguém sem permissão abriu a página de administração e recebeu um erro. A linha `DefaultForbidScheme` resolve.
- **Permissões demais.** O Keycloak mandou 7 papéis, e só 1 era meu. Copie só os que você conhece, ou alguém pode ganhar acesso por um nome que coincide.

### O que vai dar errado primeiro

**O certificado da empresa vence**, e ninguém entra mais. Leia-o sempre pelo endereço (`LoadMetadata`), e não de um arquivo copiado, e anote a data.

## Trade-offs

- **Cada cliente é uma configuração diferente.** Deixe isso no banco e em uma tela, e não no código.
- **Sair de tudo ao mesmo tempo quase nunca funciona bem.** Dê prioridade a uma sessão curta na sua aplicação.
- **Entrar começando pelo portal da empresa** precisa do `AllowUnsolicitedAuthnResponse`, que tira uma proteção. Ligue só para quem pedir.

## Documentation Links

- [Authentication handlers in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/) (doc)
- [Use cookie authentication without ASP.NET Core Identity, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/cookie) (doc)
- [WS-Federation authentication in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/ws-federation) (doc)
- [ASP.NET Core Data Protection overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/introduction) (doc)
- [ASP.NET Core handler, Sustainsys.Saml2 documentation](https://saml2.sustainsys.com/en/v2/asp.net-core.html) (doc)
- [Configuration in code, Sustainsys.Saml2 documentation](https://saml2.sustainsys.com/en/v2/code-configuration.html) (doc)
- [Sustainsys.Saml2 repository, README and SECURITY.md, GitHub](https://github.com/Sustainsys/Saml2) (doc)
- [Sustainsys.Saml2 security advisories, GitHub](https://github.com/Sustainsys/Saml2/security/advisories) (doc)
- [ITfoxtec.Identity.Saml2 repository, GitHub](https://github.com/ITfoxtec/ITfoxtec.Identity.Saml2) (doc)
- [SAML 2.0 in IdentityServer, Duende documentation](https://docs.duendesoftware.com/identityserver/saml/) (doc)
- [SAML 2.0 external provider, Duende documentation](https://docs.duendesoftware.com/identityserver/ui/login/saml-provider/) (doc)
- [SAML Security Cheat Sheet, OWASP](https://cheatsheetseries.owasp.org/cheatsheets/SAML_Security_Cheat_Sheet.html) (doc)
- [Assertions and Protocols for SAML V2.0, OASIS](https://docs.oasis-open.org/security/saml/v2.0/saml-core-2.0-os.pdf) (doc)
- [Bindings for SAML V2.0, OASIS](https://docs.oasis-open.org/security/saml/v2.0/saml-bindings-2.0-os.pdf) (doc)
- [Profiles for SAML V2.0, OASIS](https://docs.oasis-open.org/security/saml/v2.0/saml-profiles-2.0-os.pdf) (doc)
- [Metadata for SAML V2.0, OASIS](https://docs.oasis-open.org/security/saml/v2.0/saml-metadata-2.0-os.pdf) (doc)
- [XML Signature Syntax and Processing Version 1.1, W3C](https://www.w3.org/TR/xmldsig-core1/) (doc)
- [Server Administration Guide, Keycloak](https://www.keycloak.org/docs/latest/server_admin/index.html) (doc)
- [SAML protocol reference, Microsoft Entra ID, Microsoft Learn](https://learn.microsoft.com/en-us/entra/identity-platform/saml-protocol-reference) (doc)
