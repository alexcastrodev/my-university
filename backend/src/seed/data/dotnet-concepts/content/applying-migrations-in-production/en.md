---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

The easiest way of applying a migration is to do it when the program starts:

```csharp
await db.Database.MigrateAsync();
```

With one copy of the program, it works. In production there are usually several. I started 3 at the same time, and repeated it 8 times:

| Migrations waiting | .NET 10: rounds with a failure | .NET 11 |
|---|---|---|
| 1 | 0 of 8 | 0 of 8 |
| 2 | 6 of 8 | 7 of 8 |
| 3 | **8 of 8** | **8 of 8** |

```text
42701: column "X2" of relation "Products" already exists
```

It is like three people entering the kitchen together, each one with the same recipe, to make the same cake. EF Core has a lock to avoid this, but in my test, with PostgreSQL, it was only enough for one migration. This is dangerous: it works for months, until the day when two accumulate. The database ended up right. But the copies that failed did not start.

## Use Cases

- Publishing a new version with several copies.
- Renaming or removing a column without stopping the system.
- Creating an index on a large table that is in use.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### One person in the kitchen

Apply the migration in a **separate step**, before publishing the new version. There are two ways:

**A program that only does this** (*bundle*):

```bash
dotnet ef migrations bundle -o efbundle

./efbundle --connection "$CONNECTION"
```

Running it again is safe: it answered `No migrations were applied. The database is already up to date.` In your pipeline, it is one more step, with its own log.

**A SQL file**, for somebody to read and approve:

```bash
dotnet ef migrations script --idempotent -o migrate.sql
```

With `--idempotent`, each step asks before if it has already run:

```sql
IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '...') THEN
    ALTER TABLE "Products" RENAME COLUMN "Total" TO "GrandTotal";
END IF;
```

One more advantage: the application does not need permission to change tables. If somebody breaks into it, they cannot delete them.

### The old and the new live together

During the publication, for some minutes, the old version and the new one use the **same** database. If you rename a column, the old one stops working at once.

The way out is to do it in parts. To change `full_name` to `name`:

| Publication | In the database | In the code |
|---|---|---|
| 1 | Creates `name`, accepting empty | Writes in both |
| 2 | Copies the old data to `name` | Reads from `name` |
| 3 | Deletes `full_name` | Only knows `name` |

It is like changing a bridge: you build the new one beside it, move the traffic, and only then demolish the old one.

It takes more work. For a column that nobody uses yet, or a system that can stop for 5 minutes, it is not necessary.

### An index that stops the store

I created an index on a table with 4 million orders. While this, I tried to insert an order:

| Command | Time to create | How long the first insertion waited |
|---|---|---|
| `CREATE INDEX` | 0.9 s | **570 ms** |
| `CREATE INDEX CONCURRENTLY` | 1.4 s | 1 to 3 ms |

The common one closes the table for writing until it finishes. `CONCURRENTLY` lets it work, and takes longer. It cannot be inside a transaction, so write it by hand, in an empty migration:

```csharp
protected override void Up(MigrationBuilder migrationBuilder) =>
    migrationBuilder.Sql(
        "CREATE INDEX CONCURRENTLY ix_orders_customer_id ON orders (customer_id);",
        suppressTransaction: true);

protected override void Down(MigrationBuilder migrationBuilder) =>
    migrationBuilder.Sql(
        "DROP INDEX CONCURRENTLY ix_orders_customer_id;",
        suppressTransaction: true);
```

Leave it **alone** in the migration. And if it fails in the middle, it leaves a broken index, which you need to delete before trying again.

### The checklist

1. Did somebody read the SQL?
2. Does the old version work with the new database?
3. Does any command stop a large table?
4. Is there a recent backup, and has somebody already tested restoring it?

## Trade-offs

- **`MigrateAsync` when starting is still good** for a small system, with one copy, or for development.
- **A migration that changes many lines takes long.** Do it outside, in small groups, and not in the publication.
- **Going back is difficult.** It is easier to prepare the change so that the old version continues to work, and then you only go back in the code.

## Documentation Links

- [Applying migrations, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/applying) (doc)
- [Migrations overview, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/) (doc)
- [EF Core tools reference (.NET CLI), Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/cli/dotnet) (doc)
- [Breaking changes in EF Core 9, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-9.0/breaking-changes) (doc)
- [Indexes, Npgsql EF Core provider](https://www.npgsql.org/efcore/modeling/indexes.html) (doc)
