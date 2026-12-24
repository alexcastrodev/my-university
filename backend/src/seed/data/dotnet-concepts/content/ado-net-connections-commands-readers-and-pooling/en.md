---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Opening a connection to the database is expensive. So .NET works like a bicycle rental: there are some ready, you take one, use it and **give it back**.

I set a limit of 5 and forgot to give them back. Then I asked for the sixth:

```text
2001 ms -> NpgsqlException: The connection pool has been exhausted
```

It waited 2 seconds in line and gave up. When I gave back only one, the next request took 0.1 ms.

This rental is called a *pool*. EF Core and Dapper use it too, so this error appears in any project.

## Use Cases

- Understanding the error "the connection pool has been exhausted".
- Writing SQL by hand without opening a security hole.
- Inserting a lot of data quickly.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18. The numbers are from .NET 10. The ideas are valid for SQL Server and the others; only the names of the classes change.

### The base

```csharp
builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(connectionString));
```

```csharp
await using var command = dataSource.CreateCommand(
    "SELECT id, name, price FROM products WHERE category_id = @category");
command.Parameters.AddWithValue("category", categoryId);

var products = new List<ProductRow>();
await using var reader = await command.ExecuteReaderAsync();
while (await reader.ReadAsync())
    products.Add(new ProductRow(reader.GetInt32(0), reader.GetString(1), reader.GetDecimal(2)));
```

- `NpgsqlDataSource` is the rental shop. One for the whole program;
- `await using` is what gives the connection back, even if there is an error in the middle. **Never forget it**;
- `reader` reads one line at a time. A result of one million lines does not need to fit in the memory.

### How much does the pool save?

| 200 times: open, ask, close | Each one |
|---|---|
| With pool | 0.09 ms |
| Without pool | 3.33 ms |

It was 37 times faster. It is already on by default. So open late and close early: closing is only giving back.

### Never glue text into the SQL

I typed `' OR 1=1 --` in the name field:

| How the query was assembled | Lines that came |
|---|---|
| `$"... WHERE name = '{input}'"` | **3, the whole table** |
| `WHERE name = @name` | 0 |

In the first one, what the person typed became part of the command. It is as if the customer wrote on your order pad. With `@name`, the value goes separately, and is only a value.

This is SQL injection. Always use parameters, also in Dapper and in the raw SQL of EF Core.

### Inserting a lot

10,000 lines:

| Way | Time |
|---|---|
| One `INSERT` at a time | 771 ms |
| `NpgsqlBatch`, 1,000 at a time | 56 ms |
| `COPY` | **11 ms** |

One at a time, each line makes a trip to the database and back. Together, they go in the same trip:

```csharp
await using var batch = new NpgsqlBatch(connection);
foreach (var product in products)
{
    var insert = new NpgsqlBatchCommand("INSERT INTO products (name, price) VALUES (@name, @price)");
    insert.Parameters.AddWithValue("name", product.Name);
    insert.Parameters.AddWithValue("price", product.Price);
    batch.BatchCommands.Add(insert);
}
await batch.ExecuteNonQueryAsync();
```

```csharp
await using var writer = await connection.BeginBinaryImportAsync(
    "COPY products (name, price) FROM STDIN (FORMAT BINARY)");
foreach (var product in products)
{
    await writer.StartRowAsync();
    await writer.WriteAsync(product.Name);
    await writer.WriteAsync(product.Price);
}
await writer.CompleteAsync();
```

If `CompleteAsync` is missing, nothing is saved. In SQL Server, the equivalent is `SqlBulkCopy`.

### The pool ran out. And now?

1. Look for a connection, a `reader` or a `DbContext` without `await using`. It is the most common cause.
2. Look for a transaction that stays open while the code calls another API. The bicycle is stopped at somebody's door.
3. Only then think about increasing the limit. It is 100 by default, and it is **for each copy of your application**: 10 copies can ask for 1,000, and the database may not accept it.

### Do I need this in my day to day?

To write it, almost never: use [EF Core or Dapper](ef-core-ado-net-dapper-and-nosql). To understand the errors, always.

## Trade-offs

- **Fast by hand means more code**, and no help from the compiler. Keep it for the few places that need it.
- **`COPY` is all or nothing**: an invalid line cancels everything. For data that comes from outside, load it into a temporary table and check it there.
- **The time limit of a command is 30 seconds.** For a report, increase `CommandTimeout` only in it, and not for everything.

## Documentation Links

- [SQL Server connection pooling (ADO.NET), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/framework/data/adonet/sql-server-connection-pooling) (doc)
- [DbDataSource class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.data.common.dbdatasource?view=net-10.0) (doc)
- [DbBatch class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.data.common.dbbatch?view=net-10.0) (doc)
- [Npgsql basic usage, Npgsql documentation](https://www.npgsql.org/doc/basic-usage.html) (doc)
- [Npgsql connection string parameters, Npgsql documentation](https://www.npgsql.org/doc/connection-string-parameters.html) (doc)
- [Npgsql performance, Npgsql documentation](https://www.npgsql.org/doc/performance.html) (doc)
