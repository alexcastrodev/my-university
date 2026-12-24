---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The database is slow. You look at the queries running, and find this:

```sql
SELECT p."Id", p."Name", p."Price" FROM "Products" AS p WHERE p."Price" > 1
```

Which of your 80 screens did this? You do not know. Now with one more line in the code:

```csharp
var products = await db.Products
    .TagWith("Price list screen")
    .Where(p => p.Price > 1)
    .ToListAsync();
```

```sql
-- Price list screen

SELECT p."Id", p."Name", p."Price" FROM "Products" AS p WHERE p."Price" > 1
```

The name goes together to the database. It is like writing your name on the lunch box in the fridge of the company: whoever opens it knows whose it is.

EF Core writes the SQL for you. This lesson shows how to read what it wrote.

## Use Cases

- A slow screen, and you want to know why.
- Discovering if a page makes 2 queries or 200.
- Finding in the code a query that you saw in the database.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### One query: `ToQueryString`

```csharp
Console.WriteLine(db.Products.Where(p => p.Price > 1).ToQueryString());
```

It shows the SQL without running it. It is the fastest way when you already know which query you want to see.

### All of them: the log

While developing:

```csharp
options.UseNpgsql(connectionString)
    .LogTo(Console.WriteLine, [RelationalEventId.CommandExecuted]);
```

```text
Executed DbCommand (2ms) [Parameters=[@p0='?', @p1='?'], CommandType='Text', ...]
INSERT INTO "Products" ("Name", "Price") VALUES (@p0, @p1)
```

You see the time and the SQL. Open a page and **count**. If the number grows with the number of lines, it is [N+1](loading-related-data-and-n-plus-one).

In an ASP.NET Core application, the log already exists, and you control it in `appsettings.json`:

```json
{
  "Logging": {
    "LogLevel": {
      "Default": "Information",
      "Microsoft.EntityFrameworkCore.Database.Command": "Warning"
    }
  }
}
```

With `Warning`, only the errors appear. Change it to `Information` when you are investigating.

### Why is there a `?` in place of the values

They can be private data. There is a switch to show them, `EnableSensitiveDataLogging()`, and look at what I found in the log after turning it on:

```text
Parameters=[@p0='secret-password' (Nullable = false), @p1='0']
```

So turn it on only on your machine:

```csharp
if (builder.Environment.IsDevelopment())
    options.EnableSensitiveDataLogging();
```

### An error that does not say which column

The database has an empty value where your class does not accept it:

| | Message |
|---|---|
| Normal | `Column 'Name' is null.` |
| With `EnableDetailedErrors()` | `...reading a database value for property 'Product.Name'. The expected type was 'System.String'...` |

The second says the class and the property. Turn it on when you are looking for this type of error.

### A test that counts the queries

To guarantee that a page does not get worse without anybody noticing:

```csharp
public class CommandCounter : DbCommandInterceptor
{
    public int Count { get; private set; }

    public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
        DbCommand command, CommandEventData data, InterceptionResult<DbDataReader> result,
        CancellationToken ct = default)
    {
        Count++;
        return ValueTask.FromResult(result);
    }
}
```

In the test, add it with `AddInterceptors(counter)`, call the page, and check `counter.Count`. It is the best defence against N+1.

### In production

Do not turn on everything. Choose:

- the [slow queries](ef-core-interceptors-events-and-auditing), with an interceptor of a few lines;
- the tools of the database, such as `pg_stat_statements`, which add up the time of each query;
- [OpenTelemetry](opentelemetry-logs-metrics-and-traces), to see the query inside the whole request.

## Trade-offs

- **The tag is a fixed text.** Do not put the number of the user in it: each different text is another query for the database.
- **`TagWithCallSite()` writes the file and the line** by itself. It is practical, but shows the path of your machine.
- **Too much log hides what matters.** And costs money to store.

## Lab

In this lab you answer the question "what did EF Core actually send to the database?" with `ToQueryString`, `ILogger` categories and event ids, query tags and an interceptor, and you see what `EnableSensitiveDataLogging` and `EnableDetailedErrors` change. You receive a tiny catalog (`Product`) on in-memory SQLite, with no Docker or server, and several `TODO` points in the code. The core idea is that EF Core diagnostics come in layers (log, tags, interceptors) and each one shows something different: the SQL text, the parameters and how many commands were issued.

**The scenario**

The tests capture what EF Core logs with a test `ILoggerProvider` that you finish first, and then check the SQL text, the parameters in the log and the number of commands.

- `LogCapture.cs`: `ListLoggerProvider`, which stores `LogEntry` (category, level, event id, message). `Log` is empty.
- `CatalogQueries.cs`: `ExpensiveSql` and `Expensive` to implement, and `LoadOneByOne` already working (the classic N+1: one command for the ids and one per row).
- `DbFactory.cs`: `Create`, which builds the `DbContext` on SQLite and receives the logger factory, the two diagnostic flags and the interceptors.
- `CommandCounter.cs`: a `DbCommandInterceptor` that must count commands.
- `Catalog.cs` (ready): `Product`, the context and the seed.

**What you will do, step by step**

1. **Record the logs (TODO-00).** In `ListLogger.Log`, add to the owner a `LogEntry` with the category, the level, the event id and the formatted message (`formatter(state, exception)`).
2. **SQL without executing (TODO-01).** In `ExpensiveSql`, return the SQL (with the parameter header) of "products priced above `min`, ordered by name" without executing it. The variable `min` must be captured so it becomes the `@min` parameter.
3. **Tags (TODO-02).** In `Expensive`, return the same query as an `IQueryable`, tagged twice with `TagWith` ("Catalog: expensive products" and "Called from the price list screen"). Tags become comments above the SQL.
4. **Logger and flags (TODO-03).** In `DbFactory.Create`, send the EF logs to `loggerFactory` and turn sensitive data logging and detailed errors on or off according to the two flags. Read the `Executed DbCommand` message with the flags off and on (`@min='?'` versus `@min='20'`).
5. **Interceptors (TODO-04).** Still in `Create`, register the interceptors you receive.
6. **Count commands (TODO-05 and TODO-06).** In `CommandCounter`, count the command and store its text in `ReaderExecuting`, and do the same in `ReaderExecutingAsync`, which is a separate hook.

**How you know you are done**

`dotnet test` is green. You should be able to explain why `ToQueryString` does not show up in the execution log, why parameter values are hidden by default, what `EnableDetailedErrors` changes for a null property, and how the counter reveals the N+1 (1 plus the number of rows).

**Optional challenges**

- **TODO-07:** add `ExpensiveWithCallSite`, which also calls `TagWithCallSite()`. What does the comment contain?
- **TODO-08:** add `DbFactory.CreateWithLogTo(connection, Action<string> sink)`, which logs only `RelationalEventId.CommandExecuted` at `Information` through `LogTo`. The current tests do not cover these two items.

**Prerequisites:** basic EF Core queries, `Microsoft.Extensions.Logging` and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The main methods throw `NotImplementedException` and the other points (`Log`, `Create`, `CommandCounter`) are empty with `TODO-NN` comments, so the red tests show what is left.

## Documentation Links

- [Simple logging, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/logging-events-diagnostics/simple-logging) (doc)
- [Using Microsoft.Extensions.Logging in EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/logging-events-diagnostics/extensions-logging) (doc)
- [Query tags, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/tags) (doc)
- [Interceptors, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/logging-events-diagnostics/interceptors) (doc)
- [How queries work, ToQueryString, EF Core, Microsoft Learn] (doc)
