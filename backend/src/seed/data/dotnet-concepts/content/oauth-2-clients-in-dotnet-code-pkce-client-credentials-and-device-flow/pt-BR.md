---
version: 1.1
updatedAt: 2026-12-24
title: "Clientes OAuth 2.0 em Código .NET: PKCE, Client Credentials e Device Flow"
summary: "Cinquenta chamadas simultâneas fizeram cinquenta logins, quando um bastava. Como o seu programa consegue um token para chamar uma API, guarda, renova, e o que fazer quando ele é recusado."
---
## Objective

O seu serviço precisa chamar uma API que pede um token. Ele pede um ao servidor de login, e usa. Simples, até 50 requisições chegarem juntas:

| | Tokens pedidos |
|---|---|
| Cada uma pede o seu | **50** |
| Com uma trava e um cache | **1** |

Nada falha no primeiro caso. Mas, cada vez que o token vence, você ataca o seu próprio servidor de login.

Em outras lições, a sua aplicação **recebe** tokens. Nesta, ela é o cliente: vai atrás deles.

## Use Cases

- Um serviço que chama outro, sem nenhum usuário.
- Uma ferramenta de linha de comando, em que a pessoa faz login.
- Um programa em um servidor sem navegador.

## Deep Dive

Rodei o código para serviços no .NET 10.0.16 e no 11.0.1, com um servidor de teste. Os números dos outros dois fluxos são de um Keycloak de verdade.

### Qual fluxo usar

| Situação | Fluxo |
|---|---|
| Serviço para serviço | *Client credentials* |
| Programa com uma pessoa e um navegador | *Authorization code* com PKCE |
| Programa sem navegador | *Device flow* |
| Site com login | [OpenID Connect](openid-connect-entra-id-and-bff) |

### Serviço para serviço

Esta classe guarda o token, e deixa só um pedir por vez:

```csharp
public record TokenResponse([property: JsonPropertyName("access_token")] string AccessToken, [property: JsonPropertyName("expires_in")] int ExpiresIn);

public class TokenProvider(IHttpClientFactory factory)
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private string? _token;
    private DateTimeOffset _expires;

    public async Task<string> GetAsync(string? rejected, CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            if (_token is not null && _token != rejected && DateTimeOffset.UtcNow < _expires) return _token;

            var response = await factory.CreateClient("token").PostAsync("/token", new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "client_credentials",
                ["client_id"] = "worker",
                ["client_secret"] = "from-configuration",
                ["scope"] = "orders.read"
            }), ct);
            response.EnsureSuccessStatusCode();
            var data = (await response.Content.ReadFromJsonAsync<TokenResponse>(ct))!;

            _expires = DateTimeOffset.UtcNow.AddSeconds(data.ExpiresIn - 30);
            return _token = data.AccessToken;
        }
        finally { _gate.Release(); }
    }
}
```

O `- 30` renova antes do fim, para o token não vencer no caminho.

E esta põe o token em todas as chamadas:

```csharp
public class BearerHandler(TokenProvider tokens) : DelegatingHandler
{
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var token = await tokens.GetAsync(null, ct);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        var response = await base.SendAsync(request, ct);

        if (response.StatusCode != HttpStatusCode.Unauthorized || request.Content is not null) return response;

        response.Dispose();
        var retry = new HttpRequestMessage(request.Method, request.RequestUri);
        retry.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await tokens.GetAsync(token, ct));
        return await base.SendAsync(retry, ct);
    }
}
```

```csharp
builder.Services.AddHttpClient("token", c => c.BaseAddress = new Uri("https://login.example.com"));
builder.Services.AddSingleton<TokenProvider>();
builder.Services.AddTransient<BearerHandler>();
builder.Services.AddHttpClient("orders", c => c.BaseAddress = new Uri("https://orders.example.com"))
    .AddHttpMessageHandler<BearerHandler>();
```

Guarde o segredo em um [cofre](secrets-and-managed-identities-key-vault-and-workload-identity), e não no código.

### Se a API recusa o token

Ele pode ter sido cancelado antes do prazo. O handler pede um novo e tenta **só mais uma vez**:

```text
Token cancelado        a API viu 401, 200     resultado final 200
API recusa todos       a API viu 401, 401     resultado final 401
```

Nunca faça isso em um laço. Se o problema é outro, você pediria tokens sem parar.

Por simplicidade, este exemplo não repete requisições com corpo.

### Uma pessoa no terminal

Você conhece do `gh auth login`: o programa abre o navegador, a pessoa entra lá, e a resposta volta para um pequeno servidor em `http://127.0.0.1:<porta>`. Não há segredo no programa, porque qualquer um poderia extraí-lo. A proteção é o PKCE.

Não escreva isso à mão. Para o Entra, a biblioteca **MSAL** faz tudo:

```csharp
var app = PublicClientApplicationBuilder.Create("client-id")
    .WithRedirectUri("http://localhost").Build();
var result = await app.AcquireTokenInteractive(["orders.read"]).ExecuteAsync();
```

### Sem navegador

O programa mostra um código, e a pessoa o digita no celular:

```text
Abra https://login.example.com/device e digite WDJB-MJHT
```

Enquanto isso, o programa pergunta a cada 5 segundos: "já?". Se pergunta mais rápido, recebe `slow_down`, e precisa esperar 5 segundos a mais.

Cuidado: é um favorito de golpes. Alguém manda o código **dele** para você, e você aprova o login do criminoso. Ligue só para programas que precisam.

### O token de renovação

Com um usuário, existe também o *refresh token*, que pede tokens novos sem senha. Em muitos servidores ele só pode ser usado **uma vez**:

```text
renovar                        token novo, e refresh token novo
usar o antigo de novo          recusado
usar o mais novo               recusado também
```

O servidor entendeu que alguém o havia roubado, e encerrou a sessão. Então, renove em um lugar só por vez, e guarde o novo na hora.

Guarde-o como uma senha: no cofre do sistema, e nunca em um arquivo comum.

### Bibliotecas prontas

- **MSAL**: a escolha para o Entra. Mas 50 primeiras chamadas simultâneas fizeram 50 pedidos: peça um token ao iniciar.
- **Duende.AccessTokenManagement**: qualquer servidor, grátis, e fez só 1.

## Trade-offs

- **A trava faz todos esperarem por um.** São alguns milissegundos por hora.
- **Um segredo compartilhado vaza.** Muitos servidores aceitam um certificado ou uma chave assinada no lugar, e na nuvem uma [identidade gerenciada](secrets-and-managed-identities-key-vault-and-workload-identity) não precisa de segredo nenhum.
- **Não leia o token dentro do cliente**: o conteúdo é para a API. Use o `expires_in` da resposta.

## Documentation Links

- [Microsoft Authentication Library for .NET, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msal/dotnet/) (doc)
- [Client credential flows in MSAL.NET, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msal/dotnet/acquiring-tokens/web-apps-apis/client-credential-flows) (doc)
- [Acquire tokens interactively with MSAL.NET, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msal/dotnet/acquiring-tokens/desktop-mobile/acquiring-tokens-interactively) (doc)
- [Device code flow in MSAL.NET, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msal/dotnet/acquiring-tokens/desktop-mobile/device-code-flow) (doc)
- [Token cache serialization in MSAL.NET, Microsoft Learn](https://learn.microsoft.com/en-us/entra/msal/dotnet/how-to/token-cache-serialization) (doc)
- [Access tokens in the Microsoft identity platform, Microsoft Learn](https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens) (doc)
- [Scopes and the .default scope, Microsoft Learn](https://learn.microsoft.com/en-us/entra/identity-platform/scopes-oidc) (doc)
- [Make HTTP requests using IHttpClientFactory in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/http-requests) (doc)
- [Build resilient HTTP apps, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/resilience/http-resilience) (doc)
- [Access Token Management, Duende documentation](https://docs.duendesoftware.com/accesstokenmanagement/) (doc)
- [IdentityServer Community Edition, Duende](https://duendesoftware.com/products/communityedition) (doc)
- [RFC 8252, OAuth 2.0 for Native Apps, IETF](https://datatracker.ietf.org/doc/html/rfc8252) (doc)
- [RFC 8628, OAuth 2.0 Device Authorization Grant, IETF](https://datatracker.ietf.org/doc/html/rfc8628) (doc)
- [RFC 7636, Proof Key for Code Exchange, IETF](https://datatracker.ietf.org/doc/html/rfc7636) (doc)
- [RFC 7523, JWT Profile for Client Authentication, IETF](https://datatracker.ietf.org/doc/html/rfc7523) (doc)
