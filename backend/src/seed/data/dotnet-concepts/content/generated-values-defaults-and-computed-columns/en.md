---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The default is: every new account gains 10 credits.

```csharp
account.Property(a => a.Credits).HasDefaultValue(10);
```

A person is going to start without credits, so I wrote:

```csharp
db.Accounts.Add(new Account { FirstName = "Ana", Credits = 0 });
await db.SaveChangesAsync();
```

In the database: **10**.

It is like a form with an empty field. If you do not fill it in, the attendant puts the default value. The problem is that, for EF Core, `0` looks like "not filled in". It has no way of knowing that you **wanted** zero.

## Use Cases

- The creation date, without remembering to fill it in.
- A full name assembled by the database.
- Understanding why a zero or a `false` "changed by itself".

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### Three types of value from the database

```csharp
modelBuilder.Entity<Account>(account =>
{
    account.Property(a => a.Credits).HasDefaultValue(10);
    account.Property(a => a.CreatedAt).HasDefaultValueSql("now()");
    account.Property(a => a.FullName)
        .HasComputedColumnSql("(\"FirstName\" || ' ' || \"LastName\")", stored: true);
});
```

| Type | When it is calculated |
|---|---|
| `HasDefaultValue` | When creating, if you did not say anything. A fixed value |
| `HasDefaultValueSql` | When creating. An expression, such as the current time |
| `HasComputedColumnSql` | **Always**. The database takes care of it, and you cannot write in it |

After `SaveChangesAsync`, the values are already in your object. EF Core asks for them in the same trip.

### Solving the zero

Three ways out:

| Way | I sent 0 | I did not send it |
|---|---|---|
| Only `HasDefaultValue(10)` | **10** (wrong) | 10 |
| Property `int?` | 0 | 10 |
| Default value in the class | 0 | 10 |

The simplest is the third one, and I recommend starting with it:

```csharp
public int Credits { get; set; } = 10;
```

The value is in plain sight, and EF Core always sends it. Without a trap.

Use `HasDefaultValue` when **other programs** also write in the table, and need the same default. In this case, make the property `int?`. There is also `HasSentinel(-1)`, which chooses another number to mean "not filled in".

### The `bool` has the opposite surprise

With `HasDefaultValue(true)`, I created an account without saying anything about `Active`. It was saved as **`false`**, both when I said `false` and when I said nothing.

For the `bool`, EF Core always sends the value of your object. So the default goes in the class too: `public bool Active { get; set; } = true;`.

### The date of the last change

`HasDefaultValueSql("now()")` only runs when **creating**. For "changed at", there are two ways:

- in the code, with an [interceptor](ef-core-interceptors-events-and-auditing);
- in the database, with a trigger, which also sees what comes from outside the program.

```csharp
migrationBuilder.Sql("""
    CREATE FUNCTION set_updated_at() RETURNS trigger AS $$
    BEGIN
        NEW."UpdatedAt" = now();
        RETURN NEW;
    END $$ LANGUAGE plpgsql;

    CREATE TRIGGER accounts_updated_at BEFORE UPDATE ON "Accounts"
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    """);
```

```csharp
account.Property(a => a.UpdatedAt).ValueGeneratedOnAddOrUpdate();
```

This last line tells EF Core: "the database takes care of it, read it back". In my test, the new date was in the object right after saving. (In SQLite this does not happen, and in SQL Server a table with a trigger needs `UseSqlOutputClause(false)`.)

### Generated is not the same as magic

`ValueGeneratedOnAdd()` does **not** create a value. It only says: "somebody else is going to fill it in". If nobody fills it in, the insertion fails, or an empty value is saved.

## Trade-offs

- **The class or the database?** In the class it is visible and easy to test. In the database it is worth it for everybody who writes there.
- **A calculated column is tied to the database.** The `||` above does not work in SQL Server.
- **Changing a default does not change the old lines.** It is only for the next ones.

## Lab

In this lab you tell EF Core which values the database produces (defaults, clock, computed columns, triggers), so it leaves them out of the `INSERT`, reads them back, and does not confuse "not set" with an intentional `0`. You receive the `Account` entity, a `ShopDatabase.Create` that already creates the schema and a trigger, and an empty `OnModelCreating` with `TODO` comments. With a silent model, every value is sent by the application or stays empty. The core idea is that EF only lets the database decide when you declare it, and that the sentinel value of each property must be chosen carefully.

**The scenario**

An account (`Account`) has `Status`, `Credits`, `CreatedAt`, `UpdatedAt` and `FullName`, and the database should fill all of them.

- `Entities.cs`: `Account` (with `Credits` initialized to `-1` in C#, `FullName`, `Initials`) and `Ticket` (with a `Guid` `Ref`).
- `ShopDatabase.cs`: creates the schema with `EnsureCreated` and a trigger `Accounts_SetUpdatedAt` that sets `UpdatedAt` after each update.
- `ShopDbContext.cs`: where the configuration goes.

The tests run on in-memory SQLite. The lab leaves out sequences, because SQLite has none, and row versions, which belong to another concept.

**What you will do, step by step**

1. **Text default (TODO-00).** On `Status`, configure the database default `"Active"`. In C# it is null until saved, and the test expects the value to come back filled, while an explicitly set `Status` must be respected.
2. **Numeric default with a sentinel (TODO-01).** `Credits` defaults to 10 in the database, but the C# initializer is `-1` and an intentional `0` must be stored as `0`. Choose which value acts as the sentinel so EF decides when to omit the column from the `INSERT`.
3. **Database clock (TODO-02).** Make `CreatedAt` come from `HasDefaultValueSql("CURRENT_TIMESTAMP")`.
4. **Stored computed column (TODO-03).** `FullName` is `FirstName || ' ' || LastName` as a stored computed column. After changing the last name and saving, the new value must come back.
5. **Trigger (TODO-04).** `UpdatedAt` is filled by the trigger. Tell EF it is generated on add or update, and make sure the new value is read back after the trigger ran (SQLite `RETURNING` reports values before triggers).

**How you know you are done**

`dotnet test` is green. The tests also insert a row with raw SQL to prove that the defaults live in the database, not only in EF. You should be able to explain why `Credits = 0` must be stored as zero and why filtering by `FullName` becomes SQL on the computed column.

**Optional challenges**

- **TODO-05:** a client-side `GuidValueGenerator` for `Ticket.Ref`, which is not a key and so no convention generates it.
- **TODO-06:** a virtual (not stored) computed column for `Initials`, built with `upper(substr(FirstName, 1, 1)) || upper(substr(LastName, 1, 1))`. The current tests do not cover either challenge, so check the result yourself.

**Prerequisites:** basic EF Core (`DbContext`, `SaveChanges`), a little SQL (`DEFAULT`, computed columns, triggers) and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The configuration to write is in the `TODO-NN` comments inside `OnModelCreating`, and the red tests show what the model does not declare yet.

## Documentation Links

- [Generated values, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/generated-properties) (doc)
- [What's new in EF Core 8, sentinel values and database defaults, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-8.0/whatsnew#sentinel-values-and-database-defaults) (doc)
- [Sequences, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/sequences) (doc)
- [SQL Server value generation, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/value-generation) (doc)
- [SQLite provider: SaveChanges and the RETURNING clause, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/misc) (doc)
- [SQLite EF Core database provider limitations, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/limitations) (doc)
- [The RETURNING clause, SQLite](https://sqlite.org/lang_returning.html) (doc)
