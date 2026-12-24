---
version: 1.1
updatedAt: 2026-12-24
title: "Scalar, arquivos .http e geração de clientes"
summary: "O cliente gerado devolvia um Stream, e a culpa era da documentação. Como testar a sua API em uma página, guardar requisições em um arquivo, e gerar o código do cliente."
---
## Objective

Pedi a uma ferramenta que escrevesse o cliente da minha API. Duas rotas devolvem o mesmo jogo, mas o código saiu diferente:

```csharp
Task<Stream?> GetAsync(...)    // /vague/1
Task<Game?>   GetAsync(...)    // /clear/1
```

O primeiro é quase inútil: você precisa ler os bytes e adivinhar o formato. A ferramenta não errou. O [documento OpenAPI](openapi-document-generation) daquela rota não dizia o que vem na resposta.

Esta lição mostra três coisas que você ganha quando o documento é bom: uma página para testar, um arquivo de requisições, e um cliente pronto.

## Use Cases

- Deixar outras pessoas experimentarem a API sem instalar nada.
- Guardar exemplos de requisição junto com o código.
- Não escrever à mão as classes que chamam um serviço.

## Deep Dive

Usei o Scalar 2.21 e o Kiota 1.40.

### Uma página para testar: Scalar

```bash
dotnet add package Scalar.AspNetCore
```

```csharp
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.MapScalarApiReference();     // abra /scalar
}
```

Ele lista as rotas, mostra os exemplos, e deixa você mandar requisições. Os arquivos vêm da sua própria aplicação, sem depender de outro site.

Desde o .NET 9, o modelo do projeto não traz mais o Swagger UI. Se você prefere ele, ainda dá para instalar.

### Requisições em um arquivo: .http

```http
@host = http://localhost:5000

### List
GET {{host}}/games

### Create
POST {{host}}/games
Content-Type: application/json

{ "name": "Shogi" }
```

O Visual Studio, o Rider e o VS Code (com uma extensão) mostram um botão para mandar cada uma. Como é texto, vai para o Git, e serve de exemplo para quem chega.

Para outros ambientes, existe o `http-client.env.json`:

```json
{
  "dev":     { "host": "http://localhost:5000" },
  "staging": { "host": "https://staging.example.com" }
}
```

**Nunca ponha uma senha nesses arquivos.** No Visual Studio, use o `http-client.env.json.user`, e ponha-o no `.gitignore`.

### Um cliente pronto: Kiota

```bash
dotnet tool install --global Microsoft.OpenApi.Kiota
kiota generate -l CSharp -d v1.json -o Client -c GamesClient -n Games
```

A minha API de quatro rotas virou 8 arquivos. Com o pacote `Microsoft.Kiota.Bundle`, você usa assim:

```csharp
var adapter = new HttpClientRequestAdapter(new AnonymousAuthenticationProvider())
{
    BaseUrl = "http://localhost:5000"
};
var client = new GamesClient(adapter);

var all = await client.Games.GetAsync();
```

O endereço vira uma sequência de propriedades, e o editor completa. O Kiota também gera TypeScript, Python, Java, Go e outras.

Em uma máquina com **só** o .NET 11, o Kiota 1.40 não iniciou: pediu uma versão anterior do runtime.

### Se algo saiu ruim

Não mexa no código gerado: ele será sobrescrito. Conserte a API e gere de novo:

| Você vê no cliente | O que falta na API |
|---|---|
| `Stream` | Dizer o tipo da resposta, com `TypedResults` ou `Produces<T>()` |
| Uma exceção genérica em um 404 | `.ProducesProblem(404)` |

### Vale a pena gerar?

- **Muitas rotas, ou várias linguagens**: sim.
- **Duas chamadas a um serviço**: um [HttpClient](httpclient-and-ihttpclientfactory) de dez linhas é mais simples.

## Trade-offs

- **O cliente envelhece.** Se a API muda e ninguém gera de novo, ele compila e falha ao rodar. Gere no CI.
- **Quase tudo vem como opcional** (`int?`, `string?`), mesmo o que a API sempre manda. Você precisa conferir.
- **Uma página de documentação mostra todas as suas rotas.** Em produção, feche-a ou peça um login.

## Documentation Links

- [Use the generated OpenAPI documents, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/openapi/using-openapi-documents) (doc)
- [Use .http files in Visual Studio 2022, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/test/http-files) (doc)
- [Welcome to Kiota, Microsoft Learn](https://learn.microsoft.com/en-us/openapi/kiota/overview) (doc)
- [Install Kiota, Microsoft Learn](https://learn.microsoft.com/en-us/openapi/kiota/install) (doc)
- [Tutorial: Create a Minimal API with ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/tutorials/min-web-api) (doc)
- [Get started with NSwag and ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/tutorials/getting-started-with-nswag) (doc)
