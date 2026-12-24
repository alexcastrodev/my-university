---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

These two searches give the same 60 orders, among 300,000:

```csharp
db.Orders.Where(o => o.Customer == name).ToList();

db.Orders.AsEnumerable().Where(o => o.Customer == name).ToList();
```

| | Time | Memory used |
|---|---|---|
| The first | 17 ms | 0.1 MB |
| The second | **320 ms** | **224 MB** |

In the first one, you ask the librarian: "bring me the books by this author". In the second, you ask for **all** the books, and look for them at home.

EF Core translates your C# to SQL. This lesson shows where the translation ends, and how to help the database.

## Use Cases

- A list that gets slow when the table grows.
- Understanding the error "could not be translated".
- Making a page that shows results in parts.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18. The numbers are from .NET 10.

### What can be translated

```csharp
await db.Orders.Where(o => o.Customer.StartsWith("A")).ToListAsync();

await db.Orders.Where(o => IsVip(o)).ToListAsync();
```

The first one works. The second gives an error, because `IsVip` is a method of yours, and the database does not know it:

```text
The LINQ expression '...' could not be translated.
```

This error is good. The alternative would be to bring the whole table without telling you.

The ways out, in order:

1. write the rule inside the `Where`, with simple comparisons;
2. filter what you can in the database, and only then use `AsEnumerable()` for the rest.

### See the SQL

```csharp
Console.WriteLine(query.ToQueryString());
```

It shows the SQL without running it. Do this before and after updating EF Core, because the SQL for the same C# can change.

### Ask for little

- `Select` with only the columns of the screen;
- `Take` always, even when "there are few";
- `AnyAsync()` to know if something exists. It took 1 ms, and `CountAsync() > 0` took 18 ms, because it counts them all.

### Pages: the problem of `Skip`

To show page 10,000 with `Skip`, the database walks through 199,980 orders, and throws them away. It is like opening a book at page 500 by turning one by one.

The other way is a **bookmark**: keep the last order shown, and ask for the next ones after it.

But the way of writing it matters a lot. This is the form that you find in most examples, and that this lesson also taught before:

```csharp
.Where(o => o.CreatedAt < last.CreatedAt
         || (o.CreatedAt == last.CreatedAt && o.Number < last.Number))
```

I measured it, with an index on the two columns:

| Page 10,000 | Time |
|---|---|
| `Skip` | 16 ms |
| Bookmark with "or" (above) | 15 ms |
| Bookmark with "and" (below) | **1 ms** |

```csharp
var page = await db.Orders
    .Where(o => o.CreatedAt <= last.CreatedAt
             && (o.CreatedAt < last.CreatedAt || o.Number < last.Number))
    .OrderByDescending(o => o.CreatedAt).ThenByDescending(o => o.Number)
    .Take(20)
    .ToListAsync();
```

The results are the same. The difference is that `CreatedAt <= last.CreatedAt`, alone, tells the database where to start in the index. With the "or", PostgreSQL did not manage to discover it.

Two more advantages of the bookmark: it does not repeat an item when somebody creates a new one between the pages (with `Skip`, I saw this happen). But it does not let you jump to page 37. It is ideal for "load more".

### A query that runs all the time

EF Core has to understand your C# at each call. For a small query that runs thousands of times, you can leave it ready:

```csharp
public static class Queries
{
    public static readonly Func<ShopDb, int, Task<Order?>> OrderById =
        EF.CompileAsyncQuery((ShopDb db, int id) =>
            db.Orders.AsNoTracking().SingleOrDefault(o => o.Id == id));
}
```

It went from 607 to 399 microseconds. It is a small gain. Use it only if you measured it and it makes a difference.

### Changing many lines

Do not load 10,000 lines to change a column. [`ExecuteUpdateAsync`](ef-core-crud-operations-and-seeding) does it inside the database.

## Trade-offs

- **First the index, then the rest.** No trick in C# compensates for a search without an index.
- **`AsEnumerable` is not forbidden.** It is right after the filter, with few lines.
- **Measure with a lot of data.** With 10 lines, all the ways are fast.

## Documentation Links

- [How queries work, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/how-query-works) (doc)
- [Client vs. server evaluation, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/client-eval) (doc)
- [ExecuteUpdate and ExecuteDelete, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete) (doc)
- [SQL queries, FromSql and FromSqlRaw, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/sql-queries) (doc)
- [Pagination, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/pagination) (doc)
- [What is new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
