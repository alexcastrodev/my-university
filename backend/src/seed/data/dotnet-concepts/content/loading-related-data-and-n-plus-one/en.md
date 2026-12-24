---
version: 1.3
updatedAt: 2026-12-24
---
## Objective

A screen shows 1,000 orders, with the name of the customer and how many items there are. I made it in three ways:

| Way | Queries | Time |
|---|---|---|
| Fetching the details inside the `foreach` | **1,201** | 588 ms |
| `Include` | 1 | 51 ms |
| `Select` | 1 | **7 ms** |

In the first one, it is as if you went to the market for each item on the list: one trip for the milk, another one for the bread. The market is fast. What tires you is the road.

This has a name: **N+1**. One query for the list, and one more for each line. And my database was next door: with a network in the middle, each trip costs more.

## Use Cases

- A list that got slow when the data grew.
- Showing orders with the customer and the items.
- Reviewing a code before it goes to production.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18: 200 customers, 1,000 orders and 10,000 items. The times are from .NET 10.

### How it appears

```csharp
var orders = await db.Orders.ToListAsync();
foreach (var order in orders)
    Console.WriteLine($"{order.Customer.Name}: {order.Lines.Count} items");
```

There is nothing strange in this code. That is the problem. What happens depends on the configuration:

- **normal**: `order.Customer` is `null`, and you receive a `NullReferenceException`. It is ugly, but honest;
- **with *lazy loading* turned on**: each access goes to the database, hidden. It works, and you only notice it with a lot of data.

With 3 orders on your machine, nobody sees it. With 1,000 in production, everybody does.

### Solution 1: `Select`, to show

```csharp
var rows = await db.Orders
    .Select(o => new OrderRow(o.Id, o.Customer.Name, o.Lines.Count))
    .ToListAsync();
```

Ask only for what appears on the screen. The database counts the items by itself, and sends 1,000 short lines. **It is the best one for lists**, and does not need `Include`.

### Solution 2: `Include`, to change

```csharp
var order = await db.Orders
    .Include(o => o.Customer)
    .Include(o => o.Lines)
    .SingleAsync(o => o.Id == id);
```

When you need the whole objects, to change and save. You can filter: `.Include(o => o.Lines.Where(l => l.Price > 10))`.

### The trap of two lists

I put two lists in the same `Include`: items (10 for each order) and payments (10 for each order).

| | Lines that came from the database | Time |
|---|---|---|
| One query | **100,000** | 287 ms |
| `AsSplitQuery()` | 21,000 | 43 ms |

To bring them together, the database combines each item with each payment: 10 × 10 = 100 lines for each order. `AsSplitQuery` makes one query for each list:

```csharp
var orders = await db.Orders
    .Include(o => o.Lines)
    .Include(o => o.Payments)
    .AsSplitQuery()
    .ToListAsync();
```

It has a price: between one query and the other, somebody can change the data.

### Seeing the queries

Do not guess. Turn on the log in development:

```csharp
options.UseNpgsql(connectionString)
    .LogTo(Console.WriteLine, LogLevel.Information);
```

Open the screen and count. If the number of queries **grows with the number of lines**, it is N+1. More ways in [the diagnostics of EF Core](ef-core-logging-query-tags-and-diagnostics).

## Trade-offs

- **I do not recommend turning on lazy loading.** It exchanges an error that you see for a slowness that you do not.
- **`Include` for everything is also bad.** It brings columns that nobody uses. Ask for what you need.
- **Always use pages.** Even with a good query, bringing 1,000 orders for a screen is a lot.

## Documentation Links

- [Loading related data, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/related-data/) (doc)
- [Single vs. split queries, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/single-split-queries) (doc)
- [Eager loading of related data, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/related-data/eager) (doc)
- [Efficient querying, EF Core performance, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/efficient-querying) (doc)
