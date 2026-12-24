---
version: 1.1
updatedAt: 2026-12-24
title: "Versionamento de APIs com Asp.Versioning"
summary: "Troquei um número por um objeto na resposta, e o aplicativo já instalado no celular parou de funcionar. Como manter duas versões de uma API ao mesmo tempo, e como desligar a antiga."
---
## Objective

Você publica uma versão nova da sua API, e ela entra no ar na hora. O aplicativo no celular do seu cliente, não: pode ficar meses sem ser atualizado.

Fiz duas mudanças na mesma resposta e li as duas com um cliente antigo:

| Mudança | Cliente antigo |
|---|---|
| Adicionei um campo | Continuou funcionando |
| `"total": 10.5` virou `"total": { "amount": 10.5, "currency": "EUR" }` | **`JsonException`** |

Para a segunda mudança, você precisa das duas versões no ar, lado a lado. É como a farmácia que vende a embalagem nova, mas ainda aceita a receita antiga por um tempo.

## Use Cases

- Mudar o tipo ou o nome de um campo, ou remover um, sem quebrar quem já o usa.
- Avisar os clientes de que uma versão vai ser desligada, e quando.
- Começar a versionar uma API que já existe.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com a versão 10.2 do pacote. É um pacote da .NET Foundation, e não vem com o ASP.NET Core.

### Você precisa de uma versão nova?

| Mudança | Precisa? |
|---|---|
| Um campo novo na resposta | Não |
| Um campo opcional novo no pedido | Não |
| Remover ou renomear um campo | **Sim** |
| Mudar o tipo ou o significado | **Sim** |
| Tornar obrigatório um campo opcional | **Sim** |

Cada versão é mais código para manter. A mais barata é a que você não criou: muitas vezes, um campo novo **ao lado** do antigo resolve.

### Duas versões ao mesmo tempo

```bash
dotnet add package Asp.Versioning.Http
```

```csharp
builder.Services.AddProblemDetails();
builder.Services.AddApiVersioning(o => o.ReportApiVersions = true);

var app = builder.Build();
var orders = app.NewVersionedApi("Orders");
var v1 = orders.MapGroup("/orders").HasDeprecatedApiVersion(1.0);
var v2 = orders.MapGroup("/orders").HasApiVersion(2.0);

v1.MapGet("/{id:int}", (int id) => new { id, total = 10.5m });
v2.MapGet("/{id:int}", (int id) => new { id, total = new { amount = 10.5m, currency = "EUR" } });
```

```text
GET /orders/7?api-version=1.0   ->  { "id": 7, "total": 10.5 }
GET /orders/7?api-version=2.0   ->  { "id": 7, "total": { "amount": 10.5, "currency": "EUR" } }
GET /orders/7                   ->  400, ApiVersionUnspecified
GET /orders/7?api-version=3.0   ->  400, UnsupportedApiVersion
```

Com controllers, o pacote é o `Asp.Versioning.Mvc`, e a versão vai em `[ApiVersion(2.0)]`.

### Onde vai a versão?

| Onde | Exemplo | Observação |
|---|---|---|
| Na query | `?api-version=2.0` | O padrão |
| No caminho | `/v2/orders/7` | Fácil de ver e de testar |
| Em um cabeçalho | `X-Version: 2.0` | Endereço limpo, mas ninguém a vê |

Escolha **um**, e use na API inteira. No caminho:

```csharp
builder.Services.AddApiVersioning(o => o.ApiVersionReader = new UrlSegmentApiVersionReader());

var app = builder.Build();
var v2 = app.NewVersionedApi("Orders")
    .MapGroup("/v{version:apiVersion}/orders")
    .HasApiVersion(2.0);
```

No caminho, uma versão desconhecida dá um 404 vazio, sem explicar. Na query, o 400 explica o motivo.

### Desligando a antiga

Primeiro, avise. A versão 1 já está marcada com `HasDeprecatedApiVersion`. Adicione uma data:

```csharp
builder.Services.AddApiVersioning(o =>
{
    o.ReportApiVersions = true;
    o.Policies.Sunset(1.0).Effective(2027, 6, 30)
        .Link("https://example.com/v2").Title("Guide").Type("text/html");
});
```

Quem chama a versão 1 passa a receber:

```http
api-deprecated-versions: 1.0
Sunset: Wed, 30 Jun 2027 00:00:00 GMT
Link: <https://example.com/v2>; rel="sunset"; title="Guide"; type="text/html"
```

A data é **só um aviso**. Em um teste com uma data no passado, a versão 1 continuou respondendo 200. Quem desliga é você, removendo o código.

Antes disso, conte quem ainda a usa. Sem esse número, você desliga no escuro.

### Uma API que já existe

Os seus clientes não mandam versão nenhuma. Considere todos como 1.0:

```csharp
builder.Services.AddApiVersioning(o =>
{
    o.AssumeDefaultVersionWhenUnspecified = true;
    o.DefaultApiVersion = new ApiVersion(1, 0);
});
```

Chamei sem versão, e recebi a resposta antiga. Não faça da versão mais nova o padrão: cada publicação quebraria quem não diz qual quer.

### O que não precisa de versão

Uma rota criada direto no `app`, como `/health`, fica fora disso. Ela respondeu 200 sem versão nenhuma.

## Trade-offs

- **Cada versão viva custa**: testes, correções e segurança em todas.
- **Não copie o código inteiro.** Mantenha uma regra de negócio só, e deixe cada versão mudar apenas o formato da resposta.
- **Para uma API que só o seu site usa**, e que sobe junto com ele, você normalmente não precisa de versões.

## Documentation Links

- [ASP.NET API Versioning repository, GitHub](https://github.com/dotnet/aspnet-api-versioning) (doc)
- [API Version Reader, ASP.NET API Versioning Documentation](https://dotnet.github.io/aspnet-api-versioning/aspnet-core/config/reader.html) (doc)
- [Error Responses, ASP.NET API Versioning Documentation](https://dotnet.github.io/aspnet-api-versioning/aspnet-core/errors.html) (doc)
- [Version Policies, ASP.NET API Versioning Documentation](https://dotnet.github.io/aspnet-api-versioning/aspnet-core/version-policies.html) (doc)
- [API Documentation, ASP.NET API Versioning Documentation](https://dotnet.github.io/aspnet-api-versioning/aspnet-core/docs/overview.html) (doc)
- [Generate OpenAPI documents, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/openapi/aspnetcore-openapi?view=aspnetcore-10.0) (doc)
