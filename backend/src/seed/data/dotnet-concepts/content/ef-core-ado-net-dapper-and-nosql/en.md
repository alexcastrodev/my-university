---
version: 1.3
updatedAt: 2026-12-24
---
## Objective

"EF Core is slow, use Dapper." I decided to measure. The same query, bringing 100 products from PostgreSQL:

| Tool | .NET 10 | .NET 11 |
|---|---|---|
| ADO.NET | 1.04 ms | 0.77 ms |
| Dapper | 1.03 ms | 0.76 ms |
| EF Core | 1.14 ms | 1.07 ms |

The difference was between 0.1 and 0.3 **thousandths** of a second. A missing index costs hundreds of times more.

They are three ways of making the same trip: assembling the car, renting it, or taking a taxi. All of them use the same road, and the road is what takes time.

## Use Cases

- Choosing how a new project will access the database.
- Deciding if a slow query should leave EF Core.
- Using two of them together, in the same transaction.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18 and Dapper 2.1. Do not compare the two columns with each other: they were different runs.

### The same query, three times

**ADO.NET**: you do everything.

```csharp
await using var command = dataSource.CreateCommand(
    "SELECT id, name, price FROM products WHERE category_id = @category");
command.Parameters.AddWithValue("category", categoryId);

var products = new List<ProductRow>();
await using var reader = await command.ExecuteReaderAsync();
while (await reader.ReadAsync())
    products.Add(new ProductRow(reader.GetInt32(0), reader.GetString(1), reader.GetDecimal(2)));
```

**Dapper**: you write the SQL, and it assembles the objects.

```csharp
await using var connection = await dataSource.OpenConnectionAsync();
var products = await connection.QueryAsync<ProductRow>(
    "SELECT id, name, price FROM products WHERE category_id = @categoryId",
    new { categoryId });
```

**EF Core**: you write C#, and it writes the SQL.

```csharp
var products = await db.Products
    .Where(p => p.CategoryId == categoryId)
    .Select(p => new ProductRow(p.Id, p.Name, p.Price))
    .ToListAsync();
```

In the three, the value goes **separately** from the text of the query. Never glue it into the text: see [what happens](ado-net-connections-commands-readers-and-pooling).

### What do you get?

| | ADO.NET | Dapper | EF Core |
|---|---|---|---|
| Who writes the SQL | You | You | It does |
| Assembles the objects | You | It does | It does |
| Knows what changed, and saves only that | No | No | Yes |
| Creates and updates the tables | No | No | Yes, with [migrations](ef-core-migrations-workflow) |
| The compiler warns if you rename a column | No | No | Yes |

### How to choose

1. **Start with EF Core.** It solves most of the screens of a system with less code.
2. **Is a query difficult to write in C#?** Write the SQL inside EF Core itself, with [`SqlQuery`](raw-sql-unmapped-types-and-views).
3. **Are there many reports, all in SQL?** Add Dapper for them.
4. **Millions of lines entering at once?** Use the driver directly, with `COPY`: see [ADO.NET](ado-net-connections-commands-readers-and-pooling).

### Two together, in the same transaction

You do not need to choose only one. EF Core lends its connection:

```csharp
await using var transaction = await db.Database.BeginTransactionAsync();

db.Products.Add(product);
await db.SaveChangesAsync();

await db.Database.GetDbConnection().ExecuteAsync(
    "UPDATE products SET price = price * 2 WHERE category_id = @categoryId",
    new { categoryId }, transaction.GetDbTransaction());

await transaction.CommitAsync();
```

I tested it with a rollback at the end: the insertion of EF Core and the change of Dapper were undone together.

It needs `using Microsoft.EntityFrameworkCore.Storage;` for the `GetDbTransaction`.

### Is my query slow?

Before changing tools, look at the SQL that EF Core made:

```csharp
Console.WriteLine(query.ToQueryString());
```

The problem is almost always one of these: an index is missing, [one query for each line](loading-related-data-and-n-plus-one), or bringing columns that nobody uses. The three exist in Dapper too.

### And NoSQL?

EF Core also talks to [Cosmos DB and MongoDB](ef-core-nosql-cosmos-db-and-mongodb). But the way of thinking about the data is another one: the tool being the same does not mean that the model is.

## Trade-offs

- **EF Core hides the SQL.** This is comfortable, until the day it makes a bad one. Learn to read what it generates.
- **With Dapper, an error in the SQL only appears when running.** Have a test for each query.
- **Before updating EF Core, check the package of your database.** The ones that are not from Microsoft can take time to have the new version.
- **For Native AOT, there are limits** in EF Core and in Dapper. See [Native AOT](native-aot-and-its-limits).

## Lab

In this lab you run the same small domain through three data-access layers (plain ADO.NET, Dapper and EF Core) over a single in-memory SQLite database, and finish with a tiny document store. You receive the schema and the seed data ready, and the data-access classes are stubs that throw `NotImplementedException`. The core idea is to feel what each tool costs and delivers (manual SQL and mapping, manual SQL with automatic mapping, LINQ with change tracking), mix two of them in one transaction, and see what you gain and lose when the data shape is flexible. Everything runs inside the test process: no server, no Docker, no network.

**The scenario**

The domain has categories and products. The price column is called `unit_price`, but the property is called `UnitPrice`, on purpose.

- `Schema.cs` (ready): creates `Categories`, `Products` (with `CHECK (unit_price >= 0)`) and `Documents`, and seeds the categories Books, Games and Empty.
- `AdoNetProducts.cs`, `DapperProducts.cs`, `EfProducts.cs`: the stubs to implement, one per tool.
- `DocumentStore.cs`: the key and JSON document store (optional).
- `AppDbContext.cs` and `Models.cs` (ready): the EF Core context and the `Product` and `Category` entities.

Each test opens an in-memory connection and keeps it open, so the database lives as long as the test.

**What you will do, step by step**

1. **ADO.NET by hand (TODO-00).** In `FindByCategory` and `Add`, use `SqliteCommand` with parameters (never string concatenation) and map the `SqliteDataReader` row by row. `Add` uses `INSERT ... RETURNING Id` and honors `cmd.Transaction`. A hostile input such as `x'); DROP TABLE Products; --` must be stored literally.
2. **Transaction (TODO-01).** In `AddAll`, insert everything in one transaction: if a row violates the `CHECK`, nothing may stay stored.
3. **Dapper (TODO-02).** In `FindByCategory`, use `Query<T>` with an anonymous parameter object and make `unit_price` map to `UnitPrice` (`DefaultTypeMap.MatchNamesWithUnderscores` or an alias in the `SELECT`). The result must equal the ADO.NET one.
4. **No N+1 (TODO-03).** In `CategoriesWithProducts`, bring every category (including the empty one) with its products in one query: `LEFT JOIN`, `Query<Category, Product?, Category>` with `splitOn` and a dictionary to reuse the `Category`.
5. **Read-only EF Core (TODO-04).** In `ListReadOnly`, write the same query in LINQ without change tracking. The test checks that `ChangeTracker.Entries()` stays empty, while a normal query tracks.
6. **Mix in one transaction (TODO-05).** In `RaisePrices`, open an EF transaction, share `db.Database.GetDbConnection()` and pass `tx.GetDbTransaction()` to Dapper to multiply the prices. With `commit` false everything must be undone.

**How you know you are done**

`dotnet test` is green. You should be able to explain when you would choose each tool and why Dapper reported 3 updated rows even in the rollback case, yet left no trace.

**Optional challenges**

- **TODO-06:** `DocumentStore` implements `Put`, `Get` and `FindKeys` by JSON path (`json_extract`). Notice that nothing stops a document from pointing to a category that does not exist.
- **TODO-07:** `DapperProducts.AddAll` inserts a whole list with a single `Execute` call.

**Prerequisites:** basic C# and LINQ, basic SQL (SELECT, JOIN, INSERT, transactions), EF Core basics and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. Each method starts by throwing `NotImplementedException` with a `TODO-NN` comment saying what to do, so the red tests are your checklist.

## Documentation Links

- [Entity Framework Core overview, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/) (doc)
- [Database providers, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/) (doc)
- [Compare EF6 and EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/efcore-and-ef6/) (doc)
- [What's new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
- [Microsoft.Data.Sqlite overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/data/sqlite/) (doc)
- [NativeAOT support and precompiled queries (experimental), EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/nativeaot-and-precompiled-queries) (doc)
- [File-based apps, .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/sdk/file-based-apps) (doc)
- [Dapper, GitHub](https://github.com/DapperLib/Dapper) (doc)
