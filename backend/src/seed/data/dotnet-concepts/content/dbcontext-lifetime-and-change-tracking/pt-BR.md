---
version: 1.2
updatedAt: 2026-12-24
title: "Ciclo de Vida do DbContext e Change Tracking"
summary: "Uma linha fez uma consulta usar 11 MB em vez de 83. Outra fez o segundo cliente receber os dados do primeiro. Quanto tempo um DbContext vive, e o que ele anota sobre cada objeto."
---
## Objective

Carreguei os mesmos 100.000 produtos de três jeitos:

| Consulta | Memória |
|---|---|
| `db.Products.ToListAsync()` | 83 MB |
| A mesma, com `AsNoTracking()` | 52 MB |
| `Select` com só as 3 colunas que uso | **11 MB** |

O `DbContext` é um ajudante com um caderno. Para cada objeto que te entrega, ele anota uma cópia: "estava assim". Quando você diz "salve", ele compara um por um e descobre o que mudou.

É útil se você vai mudar algo. Se só vai ler, é muita anotação à toa.

## Use Cases

- Deixar uma consulta de leitura mais leve.
- Entender o erro "a second operation was started on this context".
- Usar o banco em um serviço de segundo plano.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### O que o caderno te dá

```csharp
var product = await db.Products.SingleAsync(p => p.Id == 1);
product.Price = 7;
await db.SaveChangesAsync();
```

```sql
UPDATE "Products" SET "Price" = @p0 WHERE "Id" = @p1
```

Só a coluna que mudou foi no comando. Se eu ponho o **mesmo** preço de novo, ele não manda nada.

### O que o caderno custa

Com os 100.000 produtos anotados, chamei o `SaveChangesAsync` **sem ter mudado nada**:

| | Tempo |
|---|---|
| Com 100.000 anotados | 316 ms |
| Sem nada anotado | menos de 1 ms |

Ele comparou todos, um por um, só para descobrir que não havia o que fazer.

Então, para ler:

```csharp
var products = await db.Products
    .Select(p => new ProductRow(p.Id, p.Name, p.Price))
    .ToListAsync();
```

Prefira o `Select`: ele traz menos, e nada é anotado. Use o `AsNoTracking()` quando precisa do objeto inteiro.

Uma armadilha: se você muda um objeto que veio com `AsNoTracking` e chama o `SaveChangesAsync`, ele salva **0 linhas, sem erro**. O objeto não está no caderno.

### Quanto tempo ele vive?

**Uma tarefa, um `DbContext`.** Em uma API, o `AddDbContext` já faz isso: um para cada pedido.

Se ele vive demais, fica velho. Li um produto com preço 3, outro programa mudou para 555, e li de novo com o mesmo `DbContext`: ele disse **3**. Olhou no caderno. O `ReloadAsync` trouxe o 555.

### Uma coisa por vez

```csharp
await Task.WhenAll(
    db.Products.CountAsync(),
    db.Products.MaxAsync(p => p.Price));
```

```text
InvalidOperationException: A second operation was started on this context instance...
```

Ele tem só um par de mãos. Espere uma, e depois peça a outra. Ou use dois.

Esse erro pode se esconder. Com uma tabela de só 50 linhas, repeti 200 vezes no .NET 10: falhou em 198, e **2 passaram**. Então um teste que passou não prova que o código está certo.

### Em um serviço de segundo plano

Um serviço vive a vida inteira do programa, e o `DbContext` deve viver pouco. Peça a fábrica:

```csharp
public class NightlyJob(IDbContextFactory<ShopDb> factory) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(24));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            await using var db = await factory.CreateDbContextAsync(stoppingToken);
            await db.Products.Where(p => p.Price == 0).ExecuteDeleteAsync(stoppingToken);
        }
    }
}
```

```csharp
builder.Services.AddDbContextFactory<ShopDb>(o => o.UseNpgsql(connectionString));
builder.Services.AddHostedService<NightlyJob>();
```

Se você pede o `DbContext` direto, em desenvolvimento o .NET nem deixa o programa iniciar: `Cannot consume scoped service 'ShopDb' from singleton`.

### Inserir muito

```csharp
foreach (var chunk in products.Chunk(500))
{
    db.Products.AddRange(chunk);
    await db.SaveChangesAsync();
    db.ChangeTracker.Clear();
}
```

O `Clear` arranca as páginas do caderno a cada grupo. Para 30.000 linhas, foi de 3,2 para 1,4 segundo no .NET 10, e de 2,7 para 1,6 no .NET 11.

### Cuidado com o `AddDbContextPool`

Ele usa o mesmo `DbContext` de novo nos próximos pedidos, para economizar o custo de criá-lo. O EF Core limpa o caderno. Mas ele não conhece o que **você** criou:

```csharp
public class ShopDb(DbContextOptions<ShopDb> options) : DbContext(options)
{
    public string? Tenant { get; set; }
}
```

Preenchi o `Tenant` com "Ana" no primeiro pedido. O segundo, que não tinha preenchido nada, leu:

```text
Ana
```

Em um sistema com vários clientes, isso mostra os dados de um para o outro. Com o `AddDbContextPool`, não guarde nada seu na classe. Com o `AddDbContext` comum, isso não acontece.

## Trade-offs

- **`AsNoTracking` em tudo também não é bom.** Em uma tela de edição, o caderno é o que deixa o salvamento simples.
- **O `AddDbContextPool` ganha pouco.** Criar um `DbContext` é barato perto de ir ao banco. Use só se você mediu.
- **No Blazor, a regra muda**, porque "um pedido" pode durar horas. Veja [dados no Blazor](blazor-data-access-and-streaming-rendering).

## Documentation Links

- [DbContext lifetime, configuration, and initialization, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/dbcontext-configuration/) (doc)
- [Advanced performance topics, DbContext pooling, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/advanced-performance-topics) (doc)
- [Change tracking in EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/change-tracking/) (doc)
- [Tracking vs. no-tracking queries, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/tracking) (doc)
