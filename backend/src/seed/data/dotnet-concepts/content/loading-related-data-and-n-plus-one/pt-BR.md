---
version: 1.3
updatedAt: 2026-12-24
title: "Carregando Dados Relacionados e o Problema N+1"
summary: "Uma lista de 1.000 pedidos fez 1.201 consultas ao banco. Com uma mudança, fez 1, e ficou 84 vezes mais rápida. O problema de desempenho mais comum no EF Core, e como enxergá-lo."
---
## Objective

Uma tela mostra 1.000 pedidos, com o nome do cliente e quantos itens há. Fiz de três jeitos:

| Jeito | Consultas | Tempo |
|---|---|---|
| Buscando os detalhes dentro do `foreach` | **1.201** | 588 ms |
| `Include` | 1 | 51 ms |
| `Select` | 1 | **7 ms** |

No primeiro, é como se você fosse ao mercado para cada item da lista: uma viagem para o leite, outra para o pão. O mercado é rápido. O que cansa é a estrada.

Isso tem nome: **N+1**. Uma consulta para a lista, e mais uma para cada linha. E o meu banco estava ao lado: com uma rede no meio, cada viagem custa mais.

## Use Cases

- Uma lista que ficou lenta quando os dados cresceram.
- Mostrar pedidos com o cliente e os itens.
- Revisar um código antes de ir para produção.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18: 200 clientes, 1.000 pedidos e 10.000 itens. Os tempos são do .NET 10.

### Como ele aparece

```csharp
var orders = await db.Orders.ToListAsync();
foreach (var order in orders)
    Console.WriteLine($"{order.Customer.Name}: {order.Lines.Count} items");
```

Não há nada estranho nesse código. Esse é o problema. O que acontece depende da configuração:

- **normal**: `order.Customer` é `null`, e você recebe uma `NullReferenceException`. É feio, mas honesto;
- **com *lazy loading* ligado**: cada acesso vai ao banco, escondido. Funciona, e você só percebe com muitos dados.

Com 3 pedidos na sua máquina, ninguém vê. Com 1.000 em produção, todo mundo vê.

### Solução 1: `Select`, para mostrar

```csharp
var rows = await db.Orders
    .Select(o => new OrderRow(o.Id, o.Customer.Name, o.Lines.Count))
    .ToListAsync();
```

Peça só o que aparece na tela. O banco conta os itens por conta própria, e manda 1.000 linhas curtas. **É o melhor para listas**, e não precisa de `Include`.

### Solução 2: `Include`, para mudar

```csharp
var order = await db.Orders
    .Include(o => o.Customer)
    .Include(o => o.Lines)
    .SingleAsync(o => o.Id == id);
```

Quando você precisa dos objetos inteiros, para mudar e salvar. Você pode filtrar: `.Include(o => o.Lines.Where(l => l.Price > 10))`.

### A armadilha das duas listas

Pus duas listas no mesmo `Include`: itens (10 por pedido) e pagamentos (10 por pedido).

| | Linhas que vieram do banco | Tempo |
|---|---|---|
| Uma consulta | **100.000** | 287 ms |
| `AsSplitQuery()` | 21.000 | 43 ms |

Para trazer juntos, o banco combina cada item com cada pagamento: 10 × 10 = 100 linhas para cada pedido. O `AsSplitQuery` faz uma consulta para cada lista:

```csharp
var orders = await db.Orders
    .Include(o => o.Lines)
    .Include(o => o.Payments)
    .AsSplitQuery()
    .ToListAsync();
```

Ele tem um preço: entre uma consulta e outra, alguém pode mudar os dados.

### Ver as consultas

Não adivinhe. Ligue o log em desenvolvimento:

```csharp
options.UseNpgsql(connectionString)
    .LogTo(Console.WriteLine, LogLevel.Information);
```

Abra a tela e conte. Se o número de consultas **cresce com o número de linhas**, é N+1. Mais jeitos em [o diagnóstico do EF Core](ef-core-logging-query-tags-and-diagnostics).

## Trade-offs

- **Não recomendo ligar o lazy loading.** Ele troca um erro que você vê por uma lentidão que você não vê.
- **`Include` para tudo também é ruim.** Ele traz colunas que ninguém usa. Peça o que você precisa.
- **Use sempre páginas.** Mesmo com uma boa consulta, trazer 1.000 pedidos para uma tela é muito.

## Documentation Links

- [Loading related data, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/related-data/) (doc)
- [Single vs. split queries, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/single-split-queries) (doc)
- [Eager loading of related data, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/related-data/eager) (doc)
- [Efficient querying, EF Core performance, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/efficient-querying) (doc)
