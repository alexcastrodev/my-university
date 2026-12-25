---
version: 1.1
updatedAt: 2026-12-25
---
## Objective

You arrived at a company with a ten-year-old database. Nobody wants to write by hand the classes of all the tables. One command does it: it reads the database and writes the C#. It is called *scaffold*.

It is like a house plan drawn by someone who only looked at the walls. The rooms are right. But why each one exists, only who lives there knows.

I ran it on a small old database. It got a lot right, and there were four things that you need to check. They are in this lesson.

## Use Cases

- Starting a .NET system on an old database.
- Reading a database that another team changes.
- Checking if your model matches the real database.

## Deep Dive

I ran it on .NET 10.0.16 and 11.0.1, with PostgreSQL 18. The two versions wrote the same code.

### The command

The project needs the packages of the database and `Microsoft.EntityFrameworkCore.Design`:

```bash
dotnet ef dbcontext scaffold "$CONNECTION" Npgsql.EntityFrameworkCore.PostgreSQL \
  --context LegacyDb --output-dir Models --no-onconfiguring
```

The last option matters. Without it, the address of the database, **with the password**, is written inside `LegacyDb.cs`. There is a warning, but the file is ready to go to Git.

### What it gets right

| In the database | In C# |
|---|---|
| Table `order_hdr` | Class `OrderHdr` |
| Column `cust_id` | `CustId`, with the original name saved |
| Table that only joins orders and tags | `Tags` list in the order, without a class |
| Calculated column | Calculated, with the formula |
| View | Class without a key, for reading only |

### What you need to check

**1. Relationships that are not in the database.** One table had `cust_id`, but without a foreign key. For the command, it is only a number. You add the relationship.

**2. Types that it does not know.** A column with an `enum` of PostgreSQL was **left out** of the class. There was only this line on the screen:

```text
Enum column 'public.feel.m' cannot be scaffolded, define a CLR enum type and add the property manually.
```

Read everything that the command prints.

**3. Rules.** The database only accepted `ch > 0`. The class says nothing about it. The rule still applies, but you find out when saving, with an error.

**4. Dates without a time zone.** A `timestamp` column became a common `DateTime`. When I saved `DateTime.UtcNow` in it, it failed. For the reason, see [dates in EF Core](ef-core-provider-differences-postgresql-sql-server-sqlite).

### Where to write your code

When the database changes, you run it again with `--force`. I had added one line in `Customer.cs`. It **disappeared**. The command writes the whole file again.

So never touch the generated files. The classes are `partial`, that is, they can continue in another file:

```csharp
public partial class Customer
{
    public string Label => $"{CustName} ({Status})";
}

public partial class LegacyDb
{
    partial void OnModelCreatingPartial(ModelBuilder modelBuilder)
        => modelBuilder.Entity<Loose>()
            .HasOne<Customer>().WithMany().HasForeignKey(l => l.CustId);
}
```

I ran the command again, and this file stayed whole. `OnModelCreatingPartial` is called at the end, and is the place for the relationships that are missing.

The missing `enum` also enters like this:

```csharp
public enum Mood { Ok, Bad }

public partial class Feel
{
    public Mood? M { get; set; }
}
```

And in the configuration, `UseNpgsql(connection, o => o.MapEnum<Mood>("mood"))`. The name of the column also has to be stated, with `HasColumnName("m")`.

### Who is in charge of the database?

Decide this at the start:

- **The database is in charge.** Another team changes it, and you run the command again. Do not create migrations.
- **The code is in charge.** Run the command **once**, and from there on use [migrations](ef-core-migrations-workflow). The files become yours, and you can change them.

Mixing the two gives two owners to the same table.

## Trade-offs

- **The old names come together.** `OrderHdr` is not a good name. If the code is in charge, rename the class and keep `ToTable("order_hdr")`.
- **You do not need all the tables.** `--table customer --table order_hdr` brings only those.
- **For only two or three queries**, [SQL by hand](raw-sql-unmapped-types-and-views) may be simpler than the whole model.

## Lab

In this lab you run the EF Core 10 scaffolder (the engine behind `dotnet ef dbcontext scaffold`) against a small legacy SQLite database and read what it produces: names, keys, defaults, a join table, a view, a table without a primary key and a column whose type the scaffolder had to guess. Then you change the output safely, using a hand-written `partial` class that survives a re-scaffold. You receive the legacy database and the scaffolder already built (`LegacySchema` and `CreateScaffolder`), and the rest are stubs that throw `NotImplementedException`. The core idea is that generated code is never edited: what is yours lives in another file.

**The scenario**

The legacy database uses upper-case snake names on purpose.

- `LegacySchema.cs` (ready): creates `CUSTOMER`, `ORDER_HDR`, `ORDER_LINE` (composite key), `TAG`, `ORDER_TAG` (a plain join table), `AUDIT_LOG` (no primary key) and the view `V_ORDER_TOTALS` (its `SUM` column has no declared type).
- `Scaffolding.cs`: `ScaffoldSettings` (the CLI flags as a record), plus `ScaffoldModel` and `ScaffoldToDirectory` to implement. `Scaffold` already returns file name and source text in memory.
- `Presets.cs`, `Findings.cs` and `PartialExtension.cs`: flag presets, reading the generated text and the hand-written file.

The scaffolder runs inside the test process, with no `dotnet-ef`, server or network. The tests check substrings of the generated code and compile it with Roslyn to prove your hand-written code fits.

**What you will do, step by step**

1. **Translate flags into a call (TODO-00).** In `ScaffoldModel`, call `IReverseEngineerScaffolder.ScaffoldModel` with tables, `UseDatabaseNames`, `NoPluralize`, `UseDataAnnotations`, context name and namespaces, suppressing `OnConfiguring` and the connection string warning (the equivalent of `--no-onconfiguring`).
2. **Database names (TODO-01).** In `Presets.DatabaseNames`, keep names as the database has them (`--use-database-names --no-pluralize`), so `CUSTOMER` stays `CUSTOMER`.
3. **Data annotations (TODO-02).** In `Presets.DataAnnotations`, use attributes (`[Table]`, `[Column]`, `[Key]`, `[Keyless]`) instead of Fluent calls. Notice what stays in `OnModelCreating` anyway (`OnDelete`, `ValueGeneratedNever`, the join table).
4. **Only some tables (TODO-03).** In `Presets.OnlyTables`, scaffold only the named tables or views (`--table`).
5. **Read what the scaffolder decided (TODO-04).** In `Findings.KeylessEntities`, find the keyless entities through `HasNoKey()`. In `ByteArrayProperties`, find the properties typed as `byte[]` because the view column had no declared type.
6. **Extend without editing (TODO-05).** In `PartialExtension.Source`, write a second file with `partial class LegacyDb` (`OnModelCreatingPartial`, with cascade on `OrderLine`) and `partial class Customer` (a `Display` property). It must compile with the generated code and survive a re-scaffold.

**How you know you are done**

`dotnet test` is green. You should be able to explain why the join table became skip navigations instead of a class, why `AuditLog` and the view are keyless, and why your partial file still works after adding a column and scaffolding again.

**Optional challenges**

- **TODO-06:** `ScaffoldToDirectory` writes the files to disk. Without `force` the scaffolder must refuse to overwrite (the equivalent of `--output-dir Models` and `--force`).
- **TODO-07:** `PartialExtension.SourceWithGeneratedKeys` fixes the `ValueGeneratedNever()` the scaffolder guessed for `INTEGER PRIMARY KEY` columns, keeping the cascade.

**Prerequisites:** basic C# and EF Core (DbContext, Fluent API, data annotations), basic SQL (primary and foreign keys, views) and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. Each stub throws `NotImplementedException("TODO-NN")`, so the red tests tell you which TODO is missing.

## Documentation Links

- [Reverse engineering, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/scaffolding/) (doc)
- [Custom reverse engineering templates, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/scaffolding/templates) (doc)
- [EF Core tools reference, .NET CLI, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/cli/dotnet) (doc)
- [Connection strings, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/miscellaneous/connection-strings) (doc)
- [Keyless entity types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/keyless-entity-types) (doc)
