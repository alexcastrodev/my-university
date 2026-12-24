---
version: 1.1
updatedAt: 2026-12-24
title: "Output caching e cache HTTP"
summary: "A Bia abriu a página e leu: olá, Ana. Guardar a resposta inteira pronta é o jeito mais rápido de servir uma página, e o mais fácil de mostrar os dados da pessoa errada. Como fazer direito."
---
## Objective

Uma padaria pode fazer cada pão na hora do pedido, ou deixar alguns prontos no balcão. O **output cache** é o balcão: a resposta inteira fica pronta, e o seu código nem roda.

Fiz 100 pedidos ao mesmo tempo a uma página que leva 100 ms: o código rodou **uma vez**. Depois disso, cada resposta levou cerca de 1 ms.

Mas veja isto. Uma página cumprimenta a pessoa pelo nome guardado em um cookie, e liguei o cache nela:

| Quem abriu | O que leu |
|---|---|
| Ana | olá, ana |
| Bia, em seguida | **olá, ana** |

O pão do balcão é igual para todo mundo. Esta lição mostra o que pode ir para ele.

## Use Cases

- Uma página pública com muito acesso: produtos, notícias, preços.
- Proteger o banco em um dia de promoção.
- Fazer o celular baixar menos.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### Dois lugares para guardar

| | Output cache | Cache HTTP |
|---|---|---|
| Onde fica a cópia | no **seu** servidor | no navegador **da pessoa** |
| Quem pode apagar | você, a qualquer hora | ninguém, antes do prazo |
| Bom para | economizar trabalho | economizar internet |

Você pode usar os dois juntos.

### No seu servidor

```csharp
builder.Services.AddOutputCache(o =>
    o.AddPolicy("products", p => p
        .Expire(TimeSpan.FromMinutes(1))
        .SetVaryByQuery("page")
        .Tag("products")));

var app = builder.Build();
app.UseOutputCache();

app.MapGet("/products", (int? page, AppDbContext db) =>
        db.Products.OrderBy(p => p.Id).Skip((page ?? 0) * 20).Take(20).ToListAsync())
    .CacheOutput("products");
```

O `SetVaryByQuery("page")` diz: a página 1 e a página 2 são pães diferentes. Os outros parâmetros são ignorados, então ninguém enche a sua memória com `?x=1`, `?x=2`...

### Apagando quando muda

```csharp
app.MapPost("/products", async (Product product, AppDbContext db, IOutputCacheStore cache, CancellationToken ct) =>
{
    db.Products.Add(product);
    await db.SaveChangesAsync(ct);
    await cache.EvictByTagAsync("products", ct);
    return Results.Created($"/products/{product.Id}", product);
});
```

### O que ele já recusa

Por padrão, ele **não** guarda:

- respostas a um pedido com o cabeçalho `Authorization`, ou de uma pessoa logada;
- respostas que criam um cookie;
- nada que não seja GET e HEAD, ou que não seja um 200.

É uma boa proteção, mas não salvou a Bia: o nome vinha de um cookie comum, que o ASP.NET Core não sabe que é um login. A regra: se a página muda de pessoa para pessoa, não use o `CacheOutput` nela.

### No navegador

Você dá instruções por um cabeçalho, o `Cache-Control`:

| Valor | Significa |
|---|---|
| `public, max-age=3600` | guarde por 1 hora, e não me pergunte |
| `private, no-cache` | guarde, mas me pergunte antes de usar |
| `no-store` | não guarde nada |

O nome `no-cache` engana: ele guarda, **sim**. Para dados de banco, use `no-store`.

### "Mudou?"

Com `no-cache`, o navegador pergunta se a cópia dele ainda serve. Você responde por uma versão, a **ETag**:

```csharp
app.MapGet("/products/{id:int}", async (int id, HttpContext context, AppDbContext db) =>
{
    var product = await db.Products.FindAsync(id);
    if (product is null) return Results.NotFound();

    var version = $"\"{product.Version}\"";                 // muda quando o produto muda
    context.Response.Headers.ETag = version;
    context.Response.Headers.CacheControl = "private, no-cache";

    return context.Request.Headers.IfNoneMatch == version
        ? Results.StatusCode(304)
        : Results.Ok(product);
});
```

No meu teste, com uma resposta de 50.000 bytes:

| Pedido | Resposta |
|---|---|
| O primeiro | 200, 50.000 bytes |
| Com a mesma versão | **304, 0 bytes** |

Isso economiza internet, mas não trabalho: o seu código rodou, e foi ao banco.

### O parente mais velho

Você pode encontrar o `UseResponseCaching` em projetos antigos. Prefira o output cache: no mais velho, qualquer cliente desliga o cache mandando `Cache-Control: no-cache`. No output cache, mandei esse cabeçalho e ele continuou funcionando.

## Trade-offs

- **Cada cópia da aplicação tem o próprio balcão.** Com várias, existe um pacote para guardá-lo no Redis: `Microsoft.AspNetCore.OutputCaching.StackExchangeRedis`.
- **Um erro no `max-age` não tem volta.** Quem baixou fica com o antigo até o fim do prazo. Em arquivos, ponha a versão no nome.
- **Se só uma parte da página é lenta**, guarde só essa parte, com o [HybridCache](caching-imemorycache-hybridcache-and-distributed).

## Documentation Links

- [Output caching middleware in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/output?view=aspnetcore-10.0) (doc)
- [Response caching in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/response?view=aspnetcore-10.0) (doc)
- [Response Caching Middleware in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/middleware?view=aspnetcore-10.0) (doc)
- [Overview of caching in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/overview?view=aspnetcore-10.0) (doc)
- [RFC 9111: HTTP Caching, IETF](https://www.rfc-editor.org/rfc/rfc9111.html) (doc)
