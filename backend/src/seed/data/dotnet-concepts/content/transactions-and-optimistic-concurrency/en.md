---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The stock had 100 pens. I made 50 sales at the same time, each one reading the stock, subtracting 1 and saving. There should be 50 left. I repeated it three times:

| Attempt | Stock at the end |
|---|---|
| 1 | 96 |
| 2 | 99 |
| 3 | 98 |

Almost all the sales disappeared, without an error.

Imagine two people with a copy of the same document. Both change it, and both save. The second one to save erases the work of the first, without knowing it. This is called a **lost update**.

## Use Cases

- Stock, balance, places in a class.
- Two employees editing the same record.
- Understanding a `DbUpdateConcurrencyException`.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### `SaveChangesAsync` is already "all or nothing"

If you change three things and save once, either the three enter, or none does. You do not need to do anything.

But this does **not** protect you from another person changing the same line. It is another problem.

### For a number: let the database do the calculation

```csharp
var sold = await db.Products
    .Where(p => p.Id == id && p.Stock > 0)
    .ExecuteUpdateAsync(set => set.SetProperty(p => p.Stock, p => p.Stock - 1));

if (sold == 0) return Results.Conflict("Sold out");
```

| 50 sales together | Stock | Time |
|---|---|---|
| Read, subtract and save | 94 to 99 (wrong) | |
| `ExecuteUpdateAsync` | **50** | 34 ms |

The database does one at a time. And the condition `Stock > 0` prevents selling what does not exist: with 10 pens and 50 buyers, it sold exactly 10.

For counters and stock, this is the best solution.

### For a form: a version number

When a person edits a name or a price, there is no calculation to do. Then the solution is to discover that somebody changed it first.

Put a version in the line:

```csharp
public class Product
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public int Stock { get; set; }

    [Timestamp]
    public uint Version { get; set; }
}
```

In PostgreSQL, a `uint` like this uses a number that the database already keeps in each line. In SQL Server, use `byte[]`.

When saving, EF Core says: "change it, **if the version is still the one that I read**". If it is not, it throws `DbUpdateConcurrencyException`:

```csharp
try
{
    await db.SaveChangesAsync();
    return Results.Ok();
}
catch (DbUpdateConcurrencyException)
{
    return Results.Conflict("Someone changed this product. Reload and try again.");
}
```

This is **optimistic** concurrency: nobody is locked, and the conflict is discovered at the end.

### The trap: the version that comes from the form

The person opens the form, thinks for 5 minutes, and saves. You need to compare with the version from **5 minutes ago**. So the form keeps it, and sends it back.

My first attempt was this:

```csharp
product.Version = form.Version;
```

It did not protect anything: it saved over the change of the other person, without an error. EF Core compares with the **original** value, the one that it read now. The right one is:

```csharp
var product = await db.Products.SingleAsync(p => p.Id == form.Id);
product.Name = form.Name;

db.Entry(product).Property(p => p.Version).OriginalValue = form.Version;

await db.SaveChangesAsync();
```

With this line, the conflict appeared.

### Repeating alone

You can catch the error, read again and try once more. It works, but look at the cost for the 50 sales:

| | Attempts | Time |
|---|---|---|
| Version, repeating until it works | 475 | 156 ms |
| `ExecuteUpdateAsync` | 50 | 34 ms |

And for a form, **do not repeat alone**: you would be erasing the change of the other person, which was what you wanted to avoid. Show it, and let the person decide.

## Trade-offs

- **The version is great when conflicts are rare.** For a line that everybody changes, use the calculation in the database.
- **`ExecuteUpdateAsync` does not check the version by itself.** The condition is up to you, in the `Where`.
- **On .NET 11, a deadlock also arrives as a `DbUpdateConcurrencyException`.** Look at the `InnerException` before saying that "somebody changed it".
- **When you need several `SaveChangesAsync` together**, see [transactions](explicit-transactions-savepoints-and-transactionscope).

## Documentation Links

- [Transactions, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/transactions) (doc)
- [Handling concurrency conflicts, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/concurrency) (doc)
- [Connection resiliency, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/miscellaneous/connection-resiliency) (doc)
- [Concurrency tokens, Npgsql EF Core provider](https://www.npgsql.org/efcore/modeling/concurrency.html) (doc)
