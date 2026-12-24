---
version: 1.1
updatedAt: 2026-12-24
title: "Certificados de Cliente, mTLS e API Keys no ASP.NET Core"
summary: "Exigi um certificado do cliente, e o servidor me deixou entrar sem nenhum: duas linhas estavam na ordem errada. Como um serviço prova a outro quem ele é, com um certificado ou com uma chave."
---
## Objective

Quando um programa chama a sua API, não há ninguém para digitar uma senha. Existem dois jeitos comuns de provar quem está chamando: um **certificado** ou uma **chave de API**.

Configurei o servidor para **exigir** um certificado, e o chamei sem nenhum:

| Ordem no código | Resultado |
|---|---|
| Primeiro o endereço, depois a exigência | **200, entrou** |
| Primeiro a exigência, depois o endereço | conexão recusada |

Não houve erro nem aviso. A exigência foi simplesmente ignorada. Então aqui está a primeira regra desta lição: **sempre teste o acesso que deveria falhar**.

## Use Cases

- Dois serviços da empresa conversando entre si.
- Um parceiro que chama a sua API toda noite.
- Uma integração com banco ou governo, que costuma exigir certificado.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, no Linux, com certificados feitos para o teste.

### Qual escolher

| | Chave de API | Certificado (mTLS) |
|---|---|---|
| O que o cliente guarda | um texto | um arquivo com uma chave privada |
| O segredo viaja? | sim, em toda requisição | **nunca** |
| Vence sozinho | não | sim |
| Trabalho para manter | pouco | muito |

Para parceiros, a chave quase sempre basta. Entre serviços no Azure, prefira uma [identidade gerenciada](secrets-and-managed-identities-key-vault-and-workload-identity).

### Chave de API: criando

```csharp
var id = RandomNumberGenerator.GetHexString(8, lowercase: true);
var secret = RandomNumberGenerator.GetHexString(64, lowercase: true);

var show = $"shop_{id}_{secret}";                                    // mostre uma vez só
var save = SHA256.HashData(Encoding.UTF8.GetBytes(secret));          // guarde só isto
```

- **O prefixo** (`shop_`) ajuda a achar uma chave que vazou para um repositório.
- **O `id`** serve para achar o registro sem procurar em tudo.
- **O hash** impede que quem roube o banco use as chaves.

Aqui o SHA-256 está certo, ao contrário das [senhas](cryptography-hashing-hmac-aes-gcm-and-password-hashing): o segredo é aleatório e longo, e ninguém o adivinha. Levou menos de 1 microssegundo.

### Chave de API: conferindo

```csharp
public class ApiKeyHandler(IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder,
    Dictionary<string, (string Client, byte[] Hash)> keys)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        string? sent = Request.Headers["X-Api-Key"];
        if (sent is null) return Task.FromResult(AuthenticateResult.NoResult());

        var parts = sent.Split('_');                          // shop_<id>_<secret>
        if (parts.Length != 3 || !keys.TryGetValue(parts[1], out var saved)
            || !CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(parts[2])), saved.Hash))
            return Task.FromResult(AuthenticateResult.Fail("invalid key"));

        var identity = new ClaimsIdentity([new Claim(ClaimTypes.Name, saved.Client)], Scheme.Name);
        return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), Scheme.Name)));
    }
}
```

```csharp
builder.Services.AddAuthentication("ApiKey")
    .AddScheme<AuthenticationSchemeOptions, ApiKeyHandler>("ApiKey", null);
```

No exemplo, `keys` é um dicionário. Na vida real, é uma tabela.

Sem chave, com uma chave errada ou com um texto qualquer: 401 nos três.

### Trocando uma chave sem parar o parceiro

Deixe cada cliente ter **duas** chaves ao mesmo tempo: crie a segunda, espere ele trocar, e cancele a primeira. No teste, a antiga passou a dar 401 e a nova continuou com 200.

### Certificado: a ideia

No HTTPS normal, só o servidor mostra um certificado. No **mTLS** (TLS *mútuo*), o cliente também mostra um. Ele prova que tem a chave privada sem nunca mandá-la.

```bash
dotnet add package Microsoft.AspNetCore.Authentication.Certificate
```

Primeiro, o Kestrel pede o certificado:

```csharp
builder.WebHost.ConfigureKestrel(kestrel =>
{
    kestrel.ConfigureHttpsDefaults(https =>                    // antes do ListenAnyIP
    {
        https.ClientCertificateMode = ClientCertificateMode.AllowCertificate;
        https.AllowAnyClientCertificate();                     // quem confere é a próxima parte
    });
    kestrel.ListenAnyIP(5001, listen => listen.UseHttps(serverCertificate));
});
```

Depois, o ASP.NET Core confere se ele é bom, e quem é:

```csharp
var companyCa = X509CertificateLoader.LoadCertificateFromFile("company-ca.crt");

builder.Services.AddAuthentication(CertificateAuthenticationDefaults.AuthenticationScheme)
    .AddCertificate(o =>
    {
        o.ChainTrustValidationMode = X509ChainTrustMode.CustomRootTrust;
        o.CustomTrustStore = [companyCa];
        o.RevocationMode = X509RevocationMode.NoCheck;          // veja abaixo
    });

builder.Services.AddAuthorization(o =>
    o.AddPolicy("billing", p => p.RequireClaim(ClaimTypes.Dns, "billing")));
```

Tentei de tudo:

| Certificado | Rota sem login | Rota com login | Rota com a política `billing` |
|---|---|---|---|
| Nenhum | 200 | 403 | 403 |
| Do `billing` | 200 | 200 | 200 |
| Do `reports`, da mesma empresa | 200 | 200 | **403** |
| Com o nome `billing`, feito por outra pessoa | 200 | 403 | 403 |
| Vencido | 200 | 403 | 403 |

Duas lições da tabela:

- **Ser da empresa não basta.** Sem a política, o `reports` entra onde só o `billing` deveria.
- **Só as rotas com `RequireAuthorization()` estão protegidas.** Com `AllowAnyClientCertificate()`, qualquer certificado passa pela primeira porta.

O cliente só precisa carregar o arquivo dele:

```csharp
var handler = new HttpClientHandler();
handler.ClientCertificates.Add(X509CertificateLoader.LoadPkcs12FromFile("billing.pfx", password));
var client = new HttpClient(handler);
```

### Atrás de um proxy

Se é o nginx que recebe o HTTPS, é ele quem vê o certificado, e o passa para você em um cabeçalho. A sua aplicação o lê com `AddCertificateForwarding`.

Chamei a aplicação diretamente e escrevi o cabeçalho à mão, só com a parte **pública** do certificado, que não é segredo. Resultado: **200**.

Então ninguém pode alcançar a aplicação sem passar pelo proxy, e o proxy deve sempre apagar o cabeçalho que chega de fora.

### Certificados cancelados

Por padrão, o .NET pergunta a quem emitiu se o certificado foi cancelado. Se não consegue resposta, ele **recusa**. Com um emissor particular que não publica essa lista, todo mundo fica de fora. Por isso o exemplo usa `NoCheck`.

O preço: um certificado roubado vale até vencer. Use prazos curtos, de dias, ou mantenha uma lista de quem pode entrar.

## Trade-offs

- **Certificados vencem.** É a causa mais comum de uma parada repentina. Ponha um alerta semanas antes.
- **Uma chave de API é uma senha viajando.** Só com HTTPS, nunca na URL, e nunca no log.
- **Nenhum dos dois diz qual é o usuário**, só qual é o programa. Para isso, use um [token](oauth-2-clients-in-dotnet-code-pkce-client-credentials-and-device-flow).

## Documentation Links

- [Configure certificate authentication in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/certauth) (doc)
- [Kestrel endpoints and HTTPS configuration, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/kestrel/endpoints) (doc)
- [ClientCertificateMode enum, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.server.kestrel.https.clientcertificatemode) (doc)
- [CertificateAuthenticationOptions, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.authentication.certificate.certificateauthenticationoptions) (doc)
- [Configure ASP.NET Core to work with proxy servers and load balancers, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/proxy-load-balancer) (doc)
- [X509ChainPolicy.CustomTrustStore, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.x509certificates.x509chainpolicy.customtruststore) (doc)
- [SocketsHttpHandler.SslOptions, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.socketshttphandler.ssloptions) (doc)
- [HttpClientHandler.ClientCertificates, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.httpclienthandler.clientcertificates) (doc)
- [CryptographicOperations.FixedTimeEquals, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.cryptographicoperations.fixedtimeequals) (doc)
- [RFC 8705, OAuth 2.0 Mutual-TLS Client Authentication and Certificate-Bound Access Tokens, IETF](https://datatracker.ietf.org/doc/html/rfc8705) (doc)
- [RFC 5280, Internet X.509 PKI Certificate and CRL Profile, IETF](https://datatracker.ietf.org/doc/html/rfc5280) (doc)
- [RFC 6960, Online Certificate Status Protocol, IETF](https://datatracker.ietf.org/doc/html/rfc6960) (doc)
