---
version: 1.1
updatedAt: 2026-12-24
title: "Método HTTP QUERY: requisições seguras com corpo"
summary: "Uma busca com um filtro grande não cabe na URL, e com POST ninguém sabe que pode ser repetida. O que é o novo método QUERY do HTTP, como usá-lo no .NET, e por que esperar um pouco."
---
## Objective

Você tem uma busca com um filtro de trinta campos. Qual verbo usar?

| | Aceita um corpo? | Pode ser repetido sem medo? |
|---|---|---|
| `GET` | Não | Sim |
| `POST` | Sim | Não |
| **`QUERY`** | **Sim** | **Sim** |

O `QUERY` é um método novo do HTTP, publicado em 2026 ([RFC 10008](https://www.rfc-editor.org/rfc/rfc10008)). Ele diz: "tenho um corpo, mas só quero ler".

A diferença aparece quando um servidor redireciona. Mandei os dois para o mesmo endereço:

```text
302 com POST    chegou como GET, sem o filtro
302 com QUERY   chegou como QUERY, com o filtro
```

Esta lição mostra como usá-lo no .NET, e onde ele ainda não funciona.

## Use Cases

- Uma busca com um filtro grande, em JSON.
- Leituras entre serviços que são seus.
- Entender o que é esse método quando você o encontrar.

## Deep Dive

Rodei os exemplos no .NET 10.0.16 e no 11.0.1.

### No servidor

Não existe um `MapQuery`. Use `MapMethods`:

```csharp
app.MapMethods("/products", ["QUERY"], ([FromBody] ProductFilter filter, Catalog catalog) =>
    catalog.Search(filter));
```

Funciona no .NET 10 também. Os erros saem certos sozinhos:

| Requisição | Resposta |
|---|---|
| Corpo que não é JSON | 415 |
| `GET` no mesmo endereço | 405, com `Allow: QUERY` |

### No cliente

```csharp
var request = new HttpRequestMessage(new HttpMethod("QUERY"), "/products")
{
    Content = JsonContent.Create(filter)
};
var answer = await http.SendAsync(request);
```

No .NET 11, você pode escrever `HttpMethod.Query`.

### É uma promessa

Ninguém confere se a sua rota só lê. Mas quem recebe um `QUERY` acredita nisso, e pode repeti-lo: a biblioteca de resiliência do .NET, configurada para não repetir métodos perigosos, repetiu o `QUERY` e não o `POST`. **Nunca grave nada nessa rota.**

### Cache

Deveria ser possível guardar a resposta, mas o .NET não faz isso sozinho. Com `.CacheOutput()`, duas requisições iguais rodaram a minha rota **duas vezes**.

Se você precisa, escreva uma política que inclui o corpo na chave:

```csharp
public async ValueTask CacheRequestAsync(OutputCacheContext context, CancellationToken ct)
{
    var request = context.HttpContext.Request;
    if (request.Method != "QUERY") return;

    request.EnableBuffering();
    var hash = Convert.ToHexString(await SHA256.HashDataAsync(request.Body, ct));
    request.Body.Position = 0;                              // para a rota conseguir ler

    context.CacheVaryByRules.VaryByValues["body"] = hash;   // um filtro diferente, uma resposta diferente
    context.EnableOutputCaching = context.AllowCacheLookup = context.AllowCacheStorage = true;
}
```

Sem o hash do corpo, dois filtros diferentes receberiam a mesma resposta.

### A partir do navegador

Ele sempre pede permissão antes (*preflight*). Ponha o método no CORS:

```csharp
policy.WithOrigins("https://shop.com")
      .WithMethods("GET", "QUERY")
      .WithHeaders("Content-Type");
```

### Por que esperar um pouco

Entre o cliente e você pode haver um proxy, um firewall ou uma CDN que não conhece o `QUERY`, e o recusa. Não testei esses casos. Então:

- **Entre serviços que são seus**: pode usar, depois de testar o caminho.
- **Em uma API pública**: continue com `POST /products/search`, e ofereça o `QUERY` como um extra.

## Trade-offs

- **Se o filtro cabe na URL, o `GET` é melhor**: pode ser salvo nos favoritos, e todos os caches o entendem.
- **O filtro não aparece no log de acesso**, porque está no corpo. É bom para a privacidade, e ruim para investigar.
- **O OpenAPI só conhece o `QUERY` desde a versão 3.2**: ferramentas que geram clientes podem não entender.

## Lab

Neste lab você recebe uma API pequena de catálogo que já busca com `POST /products/search`, e acrescenta a versão `QUERY` dela. A ideia central é ver que o método é cidadão de primeira classe no ASP.NET Core 11 e no `HttpClient` sem nenhum atalho, e cobrir as partes que não são automáticas: descoberta, CORS e cache. O lab usa `net11.0`, então precisa do SDK 11 do .NET.

**O cenário**

Os testes usam `WebApplicationFactory<Program>` e `HttpClient` com `HttpMethod.Query`.

- `Catalog.cs`: cinco produtos, `Search(filter)` e um contador de quantas vezes uma busca realmente rodou.
- `Program.cs`: `GET /products`, o antigo `POST /products/search` e comentários TODO onde entra o código novo.
- `ProductsClient.cs`: um cliente tipado com um `SearchAsync` para implementar.
- `QueryCachePolicy.cs`: a política de output cache que deixa o `QUERY` entrar e varia pelo hash do corpo (já escrita).

**O que você vai fazer, passo a passo**

1. **Mapear o QUERY (TODO-00).** Use `MapMethods("/products", [HttpMethods.Query], ...)` com um `ProductFilter` lido do corpo, e confira que um corpo de texto dá `415` e um corpo vazio dá `400`.
2. **Anunciar (TODO-01).** Envie `Accept-Query: application/json` no `GET /products` e na resposta do `QUERY`.
3. **Abrir o CORS (TODO-02).** Registre a política `spa` com `GET` e `QUERY` e o cabeçalho `Content-Type`, para o preflight passar.
4. **Chamar (TODO-03).** Implemente `ProductsClient.SearchAsync` com `HttpMethod.Query` e `JsonContent`.

**Como você sabe que terminou**

`dotnet test` fica todo verde. Você deve conseguir dizer por que `GET` com corpo não é opção, o que um proxy pode fazer com um método seguro e idempotente que não pode fazer com `POST`, e por que o preflight é inevitável.

**Desafios opcionais**

- **TODO-04:** registre a `QueryCachePolicy` fornecida, adicione `UseOutputCache()` e `.CacheOutput("query")`. O último teste confere que o mesmo corpo executa o filtro uma vez. Depois tente `.CacheOutput()` sem a política e veja o padrão recusar o `QUERY`.

**Pré-requisitos:** minimal APIs, `WebApplicationFactory`, a ideia de métodos seguros e idempotentes, e o SDK 11 do .NET.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. O starter compila e todos os testes falham até você fazer os TODOs em `Program.cs` e `ProductsClient.cs`.

## Documentation Links

- [The HTTP QUERY Method, RFC 10008](https://www.rfc-editor.org/info/rfc10008) (doc)
- [What's new in ASP.NET Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-11?view=aspnetcore-11.0) (doc)
- [Minimal APIs, route handlers, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/route-handlers) (doc)
- [Output caching middleware, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/output) (doc)
- [Enable CORS in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/cors) (doc)
- [HTTP semantics, RFC 9110](https://www.rfc-editor.org/rfc/rfc9110) (doc)
- [OpenAPI Specification 3.2.0](https://spec.openapis.org/oas/v3.2.0.html) (doc)
