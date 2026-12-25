---
version: 1.2
updatedAt: 2026-12-25
---
## Objective

I changed the version of the packages from 10 to 11. It compiled. I ran the same code on both:

| Code | EF Core 10 | EF Core 11 |
|---|---|---|
| `MigrateAsync()` in a project without migrations | Does nothing | **Error** |
| Search in a list mapped with `Property()` | Works | **Error** |
| Join, with a line that has no pair | 1 line | **2 lines** |

It is like moving to a new flat with the same furniture. Almost everything fits, and the one door that opens the other way catches you by surprise.

This lesson shows the traps, and in what order to do things.

## Use Cases

- Going from EF Core 10 to 11.
- Deciding if it is time to upgrade.
- An error that appeared right after the change.

## Deep Dive

I ran it on .NET 10.0.16 and 11.0.1, with PostgreSQL 18 and SQLite. The SQL Server and Cosmos DB items come from the documentation.

### 1. `Migrate` without migrations

The message on version 11:

```text
No migrations were found in assembly 'w'. A migration needs to be added before the database can be updated.
```

Before, the program opened, and the tables did not exist. Now it tells you. Choose one:

- Create the first migration, if the project should have one.
- Use `EnsureCreatedAsync()`, if it is a test or a prototype.

There is a way to turn off the warning. Do not use it: it hides exactly the problem.

### 2. Lists of simple values

```csharp
// Worked on 10, fails on 11 when searching with Contains
modelBuilder.Entity<Product>().Property(p => p.Tags);

// Works on both
modelBuilder.Entity<Product>().PrimitiveCollection(p => p.Tags);
```

Saving and reading still work. Only the search fails, with `could not be translated`. So the error waits for someone to use that filter. Without any configuration, it also works.

Look for `.Property(` on fields that are lists.

### 3. Joins that disappear

EF Core 11 removes from the SQL the tables that the query does not use. It is faster. But if your database has orders without a customer, the number of lines may change.

There is [a lesson only about this](join-pruning-and-foreign-keys-without-constraints), with a query that finds these lines. Run it before upgrading.

### 4. Lists of objects in JSON

`OwnsMany(...).ToJson()` still works, but is marked as old. The new form:

```csharp
modelBuilder.Entity<Customer>().ComplexCollection(c => c.Notes, notes => notes.ToJson());
```

I saved with the old and read with the new, in the two databases, and the data came back the same. Test with a copy of yours too.

### 5. SQL Server and Cosmos DB

From the documentation:

- **An old SQL Server.** EF Core 11 assumes the 2022 version. On 2019, state it: `UseSqlServer(connection, o => o.UseCompatibilityLevel(150))`. Without this, `Math.Max` becomes a function that the server does not have.
- **Signing in with Microsoft Entra ID.** You need to add the package `Microsoft.Data.SqlClient.Extensions.Azure`. The compiler does not warn you.
- **Cosmos DB loses fields.** A field that is in the document, and not in your class, is now **deleted** when saving. Before, it stayed. Compare the classes with the real documents before.

### In what order

1. Read the list of changes in the documentation. The link is at the end.
2. Look for orphan lines in the database.
3. Change all the EF Core packages **and the one of the database** to version 11, together.
4. Compile, and read the warnings too.
5. Run the tests with the **same database as production**.
6. Open the main pages in a test environment, with a copy of the data.

If the package of your database does not yet have version 11, stop at 3 and wait.

## Trade-offs

- **You do not need to hurry.** EF Core 10 has support until November 2028.
- **Version 11 has less time of support.** Whoever enters now will upgrade again sooner.
- **There is a gain.** One query went from 203 ms to 30 ms without changing the code. See [what is new](whats-new-in-ef-core-11).

## Documentation Links

- [Breaking changes in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/breaking-changes) (doc)
- [What's new in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/whatsnew) (doc)
- [Complex types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/complex-types) (doc)
- [Microsoft.EntityFrameworkCore, NuGet](https://www.nuget.org/packages/Microsoft.EntityFrameworkCore) (doc)
- [SQL Server provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/) (doc)
- [Applying migrations, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/applying) (doc)
- [Azure Cosmos DB provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/cosmos/) (doc)
- [Microsoft.Data.SqlClient.Extensions.Azure, NuGet](https://www.nuget.org/packages/Microsoft.Data.SqlClient.Extensions.Azure) (doc)
