---
version: 1.1
updatedAt: 2026-12-24
title: "Cache: IMemoryCache, HybridCache e cache distribuído"
summary: "Cem pessoas pediram o mesmo relatório, e o banco o fez cem vezes, mesmo com cache. Como guardar respostas prontas no .NET com o HybridCache, dividi-las pelo Redis, e apagá-las na hora certa."
---
## Objective

Um cache é um caderninho ao lado do telefone. Você procura um número uma vez, anota, e na próxima só lê.

No .NET, existe um caderninho antigo, o `IMemoryCache`, e um novo, o `HybridCache`. Fiz 100 pedidos **ao mesmo tempo**, com o caderninho vazio:

| Cache | Vezes que foi ao banco |
|---|---|
| `IMemoryCache` | **100** |
| `HybridCache` | **1** |

Com o antigo, todo mundo viu o caderninho vazio e correu para procurar. Com o novo, um vai, e os outros esperam. Isso vale mais justamente na hora com mais gente.

## Use Cases

- Uma consulta que é lenta e muda pouco, como uma lista de produtos.
- Uma chamada a um serviço de fora que cobra por uso.
- Dividir a resposta pronta entre várias cópias da aplicação.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com uma consulta de 200 ms.

### Comece pelo HybridCache

```bash
dotnet add package Microsoft.Extensions.Caching.Hybrid
```

```csharp
builder.Services.AddHybridCache(o =>
    o.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(5),
        LocalCacheExpiration = TimeSpan.FromSeconds(30)
    });
```

```csharp
string[] tags = ["products"];

app.MapGet("/products/{id:int}", async (int id, HybridCache cache, AppDbContext db, CancellationToken ct) =>
    await cache.GetOrCreateAsync(
        $"product/{id}",
        async token => await db.Products.FindAsync([id], token),
        tags: tags,
        cancellationToken: ct));
```

Leia assim: "me dê o `product/42`; se você não tem, faça isto". A primeira vez levou 201 ms. As próximas, cerca de **1 microssegundo**.

### Apagando quando o dado muda

```csharp
await db.SaveChangesAsync(ct);
await cache.RemoveByTagAsync("products", ct);
```

A **tag** é uma etiqueta. Isso apaga todos os produtos de uma vez, sem saber cada chave.

### Com várias cópias da aplicação

Cada cópia tem a própria memória. Para dividir, adicione o Redis:

```csharp
builder.Services.AddStackExchangeRedisCache(o => o.Configuration = "redis:6379");
```

Você não muda mais nada: o `HybridCache` passa a usar os dois. Ele procura primeiro na memória, depois no Redis, e só então no banco.

Pus duas cópias, A e B, com o tempo da memória em 2 segundos:

| Momento | A | B |
|---|---|---|
| A buscou, B pediu logo depois | v1 | v1, sem ir ao banco |
| A apagou | v2 | **v1**, a antiga |
| 2 segundos depois | v2 | v2 |

A não consegue apagar a memória de B. O `LocalCacheExpiration` é por quanto tempo B pode estar errada: escolha um valor que você aceita.

### Dê sempre um prazo

O `IMemoryCache` tem dois tipos:

- **absoluto**: "vale por 5 minutos", e acabou;
- **deslizante** (sliding): "vale por 5 minutos desde o último uso".

Só com o segundo, algo lido o tempo todo **nunca** vence. No meu teste, depois de 1,5 segundo de leitura constante, a entrada de 0,4 segundo ainda estava lá. Use o absoluto, ou os dois juntos.

### A lista que mudou sozinha

Peguei uma lista do cache e adicionei um item a ela. No `IMemoryCache`, a próxima pessoa recebeu a lista **com o meu item**: era o mesmo objeto. O `HybridCache` entregou uma cópia. Se você usa o antigo, guarde só coisas que ninguém altera.

### Escolhendo a chave

- Ponha um separador: `order/42/123`, e não `order42123`, que pode ser 42 e 123 ou 421 e 23.
- Inclua tudo que muda a resposta: idioma, moeda, e **a pessoa**, se os dados são dela.
- Não use texto livre do usuário: ele poderia encher a sua memória.

### Erros não são guardados

Se a consulta falha, o próximo pedido tenta de novo. É o que queremos, mas lembre: com o banco fora do ar, todo mundo vai até ele.

## Trade-offs

- **O dado pode estar velho.** Não guarde em cache o que decide dinheiro, como o saldo na hora do pagamento.
- **Ele usa memória, e não sabe a hora de parar.** O `IMemoryCache` tem um `SizeLimit`, e com ele toda entrada precisa dizer o tamanho.
- **Ele esconde uma consulta lenta.** Tente antes um [índice](/databases/database-concepts/postgresql-index-types-and-when-to-use-each) no banco: ele resolve para todos, e não envelhece.

## Documentation Links

- [HybridCache library in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/hybrid?view=aspnetcore-10.0) (doc)
- [Cache in-memory in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/memory?view=aspnetcore-10.0) (doc)
- [Distributed caching in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/distributed?view=aspnetcore-10.0) (doc)
- [Caching overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/caching/overview?view=aspnetcore-10.0) (doc)
- [Caching in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/caching) (doc)
