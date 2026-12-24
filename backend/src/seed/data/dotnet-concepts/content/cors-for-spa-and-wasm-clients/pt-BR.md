---
version: 1.1
updatedAt: 2026-12-24
title: "CORS para SPAs e clientes WebAssembly"
summary: "A API respondeu 200, e o navegador disse que estava bloqueado. O que é CORS, por que o curl nunca mostra o problema, e como liberar só o seu front-end."
---
## Objective

Chamei a minha API fingindo ser um site que ela não conhece:

```text
GET /    Origin: http://evil.test

200 OK
rodou 3
```

A API rodou e respondeu. Mas, em um navegador, a página daquele site receberia só um erro: `blocked by CORS policy`.

**CORS** é uma regra do **navegador**: a página de um endereço não pode ler a resposta de outro, a não ser que esse outro permita. O servidor só manda a permissão. Quem bloqueia é o navegador.

É por isso que funciona no `curl` e no Postman, e falha no front-end.

## Use Cases

- Um front-end em Angular ou React em `localhost:4200`, e a API em `localhost:5000`.
- Um site em `shop.com` que chama `api.shop.com`.
- Entender um erro que não aparece no log do servidor.

## Deep Dive

Rodei o servidor no .NET 10.0.16 e no 11.0.1. As mensagens do navegador são do Chrome.

### Liberando o seu front-end

```csharp
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins("https://shop.com")
    .WithMethods("GET", "POST")
    .WithHeaders("Content-Type")));

var app = builder.Build();
app.UseCors();
app.UseAuthentication();   // escreva estas duas, se a API tem login
app.UseAuthorization();
```

Agora a resposta tem uma linha a mais, e o navegador aceita:

```text
Access-Control-Allow-Origin: https://shop.com
```

### A pergunta antes

Para um `PUT`, um JSON ou um cabeçalho `Authorization`, o navegador pergunta antes de mandar. É o **preflight**, uma requisição com o método `OPTIONS`:

```text
OPTIONS /
Access-Control-Request-Method: PUT

204
Access-Control-Allow-Methods: GET,POST
```

`PUT` não está na lista, então o navegador nem manda a requisição de verdade. No DevTools, você vê um `OPTIONS` e nada depois dele.

### Os quatro erros mais comuns

| Erro | O que acontece |
|---|---|
| `WithOrigins("https://shop.com/")`, **com barra no fim** | Nenhuma permissão é mandada, e não há aviso |
| `127.0.0.1` no lugar de `localhost` | São endereços diferentes |
| `UseCors` **depois** do `UseAuthorization` | Veja abaixo |
| `AllowAnyOrigin()` com `AllowCredentials()` | A aplicação dá erro, e explica |

No terceiro, uma pessoa sem login recebe:

```text
UseCors antes     401 + Access-Control-Allow-Origin    a página vê o 401
UseCors depois    401                                  a página vê um erro de CORS
```

E você passa a tarde procurando um problema de CORS, quando era só o login que expirou.

Acontece também se você escreve **só** `app.UseCors()`: o ASP.NET Core acrescenta a autorização sozinho, e a põe antes. É por isso que o exemplo tem as três linhas.

### Com cookies

Os dois lados precisam concordar:

```csharp
p.WithOrigins("https://shop.com").AllowAnyHeader().AllowAnyMethod().AllowCredentials();
```

```javascript
fetch("https://api.shop.com/orders", { credentials: "include" });
```

### Um cabeçalho que a página não vê

A API mandou `X-Total: 42`, e o JavaScript leu `null`. Libere com `.WithExposedHeaders("X-Total")`.

### Ele não protege a sua API

Qualquer um a chama com `curl`, sem perguntar ao navegador. O CORS protege o **usuário**, contra outros sites que ele visita. Para proteger a API, use [autenticação](authentication-and-authorization-fundamentals).

E não escreva `AllowAnyOrigin()` "só para funcionar": com cookies não vale, e sem eles você deu permissão a todos os sites.

## Trade-offs

- **O melhor CORS é nenhum**: se o front-end e a API estão no mesmo endereço, com um [proxy](reverse-proxy-and-api-gateway-with-yarp) na frente, o navegador não pergunta nada.
- **O preflight dobra as requisições.** `SetPreflightMaxAge(TimeSpan.FromMinutes(10))` guarda a resposta, e atrasa mudanças na regra em até 10 minutos.
- **Guarde os endereços na configuração**, porque eles mudam entre desenvolvimento e produção.

## Documentation Links

- [Enable Cross-Origin Requests (CORS) in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/cors) (doc)
- [Cross-Origin Resource Sharing (CORS), MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) (doc)
- [Fetch Standard: CORS protocol](https://fetch.spec.whatwg.org/#http-cors-protocol) (doc)
- [Call a web API from ASP.NET Core Blazor, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/call-web-api) (doc)
- [Use the IHttpClientFactory, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/httpclient-factory) (doc)
