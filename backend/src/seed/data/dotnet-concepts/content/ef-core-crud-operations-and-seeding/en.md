---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

```csharp
db.Customers.Add(new Customer { Name = "Zoe", Email = "zoe@shop.com" });
```

I ran this line and counted the customers called Zoe in the database: **0**. No error, no warning.

EF Core works like a shopping list. `Add` only writes on the list. Who goes to the market is `SaveChangesAsync`. After calling it, the count was 1.

This lesson shows the four operations that every system does: create, read, update and delete.

## Use Cases

- Making the first screens of a system with a database.
- Changing many lines without loading them.
- Putting in the initial data that the system needs to work.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### The model

```csharp
public class Customer
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
}

public class ShopDb(DbContextOptions<ShopDb> options) : DbContext(options)
{
    public DbSet<Customer> Customers => Set<Customer>();
}
```

```csharp
builder.Services.AddDbContext<ShopDb>(options => options.UseNpgsql(connectionString));
```

Each class is a table, and each property is a column. `ShopDb` is the door to the database.

### Create

```csharp
var customer = new Customer { Name = "Zoe", Email = "zoe@shop.com" };
db.Customers.Add(customer);
await db.SaveChangesAsync();

Console.WriteLine(customer.Id);
```

After saving, the `Id` that the database chose is already in the object.

You can put several things on the list and call `SaveChangesAsync` only once. They go together: **either everything is saved, or nothing is**.

### Read

```csharp
var one = await db.Customers.FindAsync(id);

var list = await db.Customers
    .Where(c => c.Name.StartsWith("A"))
    .OrderBy(c => c.Name)
    .Select(c => new { c.Id, c.Name })
    .Take(20)
    .ToListAsync();
```

- `FindAsync` searches by the key, and returns `null` if it does not exist.
- The query only goes to the database at `ToListAsync`. Before it, you are only assembling the request.
- `Select` brings only what you are going to show. `Take` protects you from a table that has grown.

### Update

```csharp
var customer = await db.Customers.FindAsync(id);
if (customer is null) return Results.NotFound();

customer.Name = "Zoe Silva";
await db.SaveChangesAsync();
```

There is no `Update` command here. EF Core [notices what changed](dbcontext-lifetime-and-change-tracking), and sends only that column.

### Delete

```csharp
db.Customers.Remove(customer);
await db.SaveChangesAsync();
```

Look before at what goes together: deleting a customer can [delete the orders](relationships-keys-and-delete-behavior).

### Many lines at once

To double the price of 10,000 lines:

| Way | Time |
|---|---|
| Load all, change and save | 372 ms |
| `ExecuteUpdateAsync` | **83 ms** |

```csharp
await db.Lines.ExecuteUpdateAsync(set =>
    set.SetProperty(line => line.Price, line => line.Price * 2));

await db.Lines.Where(line => line.Price == 0).ExecuteDeleteAsync();
```

It makes the change inside the database, without bringing anything. But be careful: **it goes at once**, without `SaveChangesAsync`. And a forgotten `Where` changes the whole table.

### The database is the last guard

I tried an order for a customer that does not exist, and an e-mail that was already registered:

```text
23503: insert or update on table "Orders" violates foreign key constraint
23505: duplicate key value violates unique constraint "IX_Customers_Email"
```

They arrive as `DbUpdateException`. Checking before with an `Any` is good for giving a nice message. But two people can register at the same moment. Only the database guarantees it.

### Initial data

```csharp
options.UseNpgsql(connectionString)
    .UseSeeding((context, _) =>
    {
        if (context.Set<Category>().Any()) return;
        context.Set<Category>().Add(new Category { Name = "Books" });
        context.SaveChanges();
    })
    .UseAsyncSeeding(async (context, _, ct) =>
    {
        if (await context.Set<Category>().AnyAsync(ct)) return;
        context.Set<Category>().Add(new Category { Name = "Books" });
        await context.SaveChangesAsync(ct);
    });
```

The question at the beginning ("is there already something?") is necessary, because this runs at **each** migration. Write both versions: the tool of the command line uses the one without `Async`.

## Trade-offs

- **One `SaveChangesAsync` for each line in a loop is slow.** Put everything on the list, and save at the end.
- **Do not deliver the class of the table directly in the API.** Use another class, with only what may go out: see [DTOs](dtos-and-the-api-contract).
- **`ExecuteUpdateAsync` does not warn the objects already loaded.** They stay with the old value.

## Lab

In this lab you get a game service and a seed helper whose methods still throw `NotImplementedException`. Your job is to implement CRUD with EF Core on SQLite, project straight into DTOs and seed the reference rows that a foreign key depends on. The core idea is to feel the difference between what the change tracker knows and what actually reached the database, and when it is worth loading an entity or issuing a single SQL statement.

**The scenario**

`Game` has a mandatory `GenreId`, so no game can be stored until the `Genres` table has rows. The tests run against an in-memory SQLite database and use a **new context for every check**, so a passing test proves the data reached the database and not just the change tracker.

- `Models.cs`: the `Game` and `Genre` entities and the DTOs `CreateGameDto`, `GameDetailsDto` and `GameSummaryDto`.
- `GameStoreContext.cs`: the `DbContext` with `Games` and `Genres`.
- `GameStoreDb.cs`: the seed of the five genres (`Fighting`, `Roleplaying`, `Sports`, `Racing`, `Kids and Family`) and `ConfigureSeeding`.
- `GameService.cs`: the service with `CreateAsync`, `GetByIdAsync`, `ListAsync`, `UpdatePriceAsync`, `DeleteAsync` and an optional `SetPriceAsync`.

**What you will do, step by step**

1. **Seed the genres idempotently (TODO-00 and TODO-01).** In `SeedGenres`, do nothing when the `Genres` table already has rows (the seed runs on every migrate); otherwise add one `Genre` per entry in `GenreNames` and save. In `SeedGenresAsync`, do the same with the asynchronous EF Core methods.
2. **Hook the seed into the options (TODO-02).** In `ConfigureSeeding`, wire both methods with `UseSeeding` (for `Migrate`/`EnsureCreated`) and `UseAsyncSeeding` (for the async versions).
3. **Create (TODO-03).** In `CreateAsync`, build a `Game` from the DTO, add it to the context, save and return the id the database generated. A game whose genre does not exist must fail with `DbUpdateException`.
4. **Read one record (TODO-04).** In `GetByIdAsync`, look it up by primary key; return `null` when it does not exist, otherwise a `GameDetailsDto` (never the entity itself).
5. **List with a projection (TODO-05).** In `ListAsync`, project every game, ordered by `Id`, straight into a `GameSummaryDto` carrying the genre NAME, without loading entities you will not modify. The test checks that the change tracker stayed empty.
6. **Update and delete (TODO-06 and TODO-07).** In `UpdatePriceAsync`, load the game, change only the price and save, returning `false` when it does not exist. In `DeleteAsync`, delete with a single statement and without loading the game, and do not fail when the id does not exist.

**How you know you are done**

`dotnet test` is all green. You should be able to explain why the seed must be idempotent, why `ListAsync` leaves nothing tracked and why `DeleteAsync` needs no `SELECT` before the `DELETE`.

**Optional challenges**

- **TODO-08:** implement `SetPriceAsync` with `ExecuteUpdateAsync`: a single `UPDATE`, no tracking.
- **TODO-09:** turn on `LogTo(Console.WriteLine)` in the test options and read the SQL that `ListAsync` and `DeleteAsync` produce. Is there a join? Is there a `SELECT` before the `DELETE`?

**Prerequisites:** C# and LINQ, `async`/`await`, basic EF Core concepts (`DbContext`, `DbSet`) and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. In the starter state the methods throw `NotImplementedException` and the tests fail, with each TODO marked in a comment in `GameStoreDb.cs` and `GameService.cs`.

## Documentation Links

- [Getting started with EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/get-started/overview/first-app) (doc)
- [Saving data in EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/) (doc)
- [ExecuteUpdate and ExecuteDelete, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete) (doc)
- [Data seeding, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/data-seeding) (doc)
- [Tracking vs no-tracking queries, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/tracking) (doc)
