---
version: 1.2
updatedAt: 2026-12-24
title: "Binding de Parâmetros e Endpoint Filters"
summary: "Esqueci de registrar um serviço, e a rota funcionou, com um objeto vazio. Como receber os seus próprios tipos nos parâmetros, juntar vários em um, e rodar uma regra antes da rota."
---
## Objective

Esta rota precisa de um serviço. Esqueci de registrá-lo:

```csharp
app.MapPost("/orders", (PriceService prices) => ...);
```

| Requisição | Resposta |
|---|---|
| Sem corpo | 400, sem explicação |
| Com o corpo `{}` | **200. Rodou, com um serviço vazio** |

Como o .NET não achou o serviço, pensou que o parâmetro era o JSON do corpo, e criou um a partir do `{}`. (As regras básicas estão em [outra lição](minimal-apis-routing-and-route-groups).)

Esta lição mostra como dizer exatamente de onde vem cada coisa, e como rodar código antes e depois de uma rota.

## Use Cases

- Receber `/map?p=12.3,10.1` já como um ponto.
- Diminuir um método com oito parâmetros.
- Aplicar a mesma regra a várias rotas.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### Diga de onde vem

```csharp
app.MapPost("/orders", (
    [FromBody] CreateOrder order,
    [FromHeader(Name = "X-Tenant")] string tenant,
    [FromServices] PriceService prices) => ...);
```

Com o `[FromServices]`, o serviço esquecido dá **500** na hora, e o log diz qual falta. É melhor que um preço errado.

### Vários parâmetros em um só

```csharp
public record SearchRequest(
    [FromRoute] string Category,
    [FromQuery] int Page,
    [FromHeader(Name = "X-Tenant")] string Tenant);

app.MapGet("/search/{category}", ([AsParameters] SearchRequest r) => r.ToString());
```

```text
GET /search/books?page=3    X-Tenant: acme
SearchRequest { Category = books, Page = 3, Tenant = acme }
```

### Um tipo seu

Crie um `TryParse` nele:

```csharp
public readonly record struct Point(double X, double Y)
{
    public static bool TryParse(string? text, IFormatProvider? format, out Point point)
    {
        point = default;
        if (text?.Split(',') is not [var a, var b]) return false;
        if (!double.TryParse(a, format, out var x) || !double.TryParse(b, format, out var y)) return false;
        point = new(x, y);
        return true;
    }
}

app.MapGet("/map", (Point p) => $"{p.X} | {p.Y}");
```

| Requisição | Resposta |
|---|---|
| `/map?p=1.5,2` | `1.5 \| 2` |
| `/map?p=1.5` | 400 |

Use o `format` que você recebe. Com ele, `1.5` é sempre um e meio, mesmo em um servidor configurado em português.

### Listas

`/arr?ids=1&ids=2` preenche um `int[] ids`. Cuidado: sem nenhum `ids`, a lista vem **vazia**, e não como um erro.

### Filtros: antes e depois da rota

```csharp
var games = app.MapGroup("/games").AddEndpointFilter(async (context, next) =>
{
    // antes
    var result = await next(context);
    // depois
    return result;
});
```

Com um filtro no grupo e outro na rota, a ordem foi:

```text
grupo> filtro> rota <filtro <grupo
```

Para recusar, devolva uma resposta sem chamar o `next`:

```csharp
app.MapPost("/games", (CreateGame data) => ...)
   .AddEndpointFilter(async (context, next) =>
   {
       var data = context.Arguments.OfType<CreateGame>().First();
       return data.Name.Contains('<')
           ? Results.Problem("Invalid name.", statusCode: 422)
           : await next(context);
   });
```

### O filtro roda mesmo com um valor inválido

Chamei `/filter/abc`, em uma rota que espera um número:

```text
400 Bad Request
X-Filter: viu 0
```

O filtro rodou, e recebeu **zero**. Só depois veio o 400. Então, não grave nada nem cobre ninguém em um filtro antes de chamar o `next`.

### Um filtro ou um middleware?

Um filtro vê os parâmetros já convertidos, e vale para algumas rotas. Um [middleware](middleware-pipeline-and-program-cs) vale para tudo.

## Trade-offs

- **O `TryParse` responde um 400 sem explicação.** Se o cliente precisa saber o motivo, receba uma `string` e converta você mesmo.
- **Evite `context.GetArgument<T>(2)`**: o número muda se alguém troca a ordem dos parâmetros. Procure pelo tipo, como no exemplo.
- **Formulários com login por cookie precisam de proteção contra CSRF**: não a desligue com `DisableAntiforgery()` só para funcionar.

## Lab

Neste lab você recebe uma API com vários endpoints pela metade, e a primeira coisa que você nota é que todos falham com 500, até os que você não tocou. O seu trabalho é descobrir por quê e depois construir os binders customizados e um filtro. A ideia central é entender como os Minimal APIs ligam os parâmetros do handler (rota, query, header, serviços, body), como estender o binding com `TryParse` e `BindAsync`, como expandir um tipo de request com `[AsParameters]` e como rodar uma regra em volta de um grupo inteiro com um endpoint filter.

**O cenário**

Uma API de exemplo com endpoints que exercitam cada fonte de binding. Os testes usam `WebApplicationFactory<Program>`.

- `Program.cs`: mapeia `/map`, `/who`, `/search/{category}`, `/time` e um grupo `/orders`.
- `Point.cs`: `TryParse` para `/map?p=12.3,10.1`.
- `Caller.cs`: `BindAsync` para `/who`.
- `SearchRequest.cs`: um record usado com `[AsParameters]`.
- `Clock.cs`: o serviço usado por `/time`.
- `CreateOrder.cs` e `OrderValidationFilter.cs`: o body do pedido e o filtro que o valida.

**O que você vai fazer, passo a passo**

1. **Achar o 500 geral (TODO-00).** Leia o log da primeira requisição e registre em `Program.cs` o serviço que falta. Um único handler com assinatura ruim derruba a aplicação inteira, por isso todos os endpoints falham.
2. **Explicitar a origem do `Clock` (TODO-01).** Em `/time`, marque o parâmetro com uma fonte explícita, para que um registro esquecido nunca caia no body da requisição.
3. **Parsear o `Point` (TODO-02).** Em `Point.TryParse`, leia `x,y` (dois doubles separados por vírgula) e devolva `false` se faltar ou estiver malformado. Use a cultura invariante para que `12.3` funcione em qualquer servidor.
4. **Ligar o `Caller` (TODO-03).** Em `Caller.BindAsync`, leia o nome do header `X-Caller` e, se faltar, da query `caller`. Devolva `null` (um 400) se nenhum tiver valor. Não lance exceção: ela viraria 500.
5. **Dar uma fonte a cada propriedade (TODO-04).** Em `SearchRequest`, `Category` vem da rota, `Page` da query e `Tenant` do header `X-Tenant`.
6. **Escrever e anexar o filtro (TODO-05 e TODO-06).** Em `OrderValidationFilter`, devolva `Results.ValidationProblem(...)` quando `Name` estiver em branco (chave `name`) ou `Quantity` não for positiva (chave `quantity`); caso contrário, troque o argumento 0 por uma cópia com `Name` aparado, para o handler só ver dados limpos. Depois anexe o filtro ao grupo `/orders` em `Program.cs`.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar por que um único handler quebrado derruba todos os endpoints, quando um `BindAsync` devolve 400 em vez de 500 e por que o filtro roda antes do handler.

**Desafios opcionais**

- **TODO-07:** remova o registro do TODO-00 e chame `/time` com e sem `[FromServices]`. Compare os status.
- **TODO-08:** adicione um parâmetro `[FromHeader] int[]` e envie `X-Nums: 3, 4`. O que acontece quando o header falta?

**Pré-requisitos:** Minimal APIs e route groups básicos, records e membros estáticos em C# e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. No estado inicial quase todos os testes falham (até os de endpoints que você ainda não tocou), e os TODOs estão marcados em comentário nos arquivos.

## Documentation Links

- [Parameter binding in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding) (doc)
- [Filters in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/min-api-filters) (doc)
- [Antiforgery with Minimal APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/anti-request-forgery) (doc)
- [What's new in ASP.NET Core 10, Minimal APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
- [Route handlers in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/route-handlers) (doc)
