---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A search for the name of the customer, in two ways that look almost the same:

```csharp
db.Orders.FromSqlRaw("SELECT * FROM \"Orders\" WHERE \"Customer\" = '" + name + "'")

db.Orders.FromSql($"""SELECT * FROM "Orders" WHERE "Customer" = {name}""")
```

In the name field, I typed `' or 1=1 --`:

| | Orders returned |
|---|---|
| The first | **300,000** (all) |
| The second | 0 |

In the first one, what the person types becomes part of the **order** given to the database. It is like a blank cheque: whoever fills it in decides the value. This is *SQL injection*. In the second, the text goes separately, as a **value**, and never becomes an order.

LINQ solves almost everything. This lesson is for the rest: how to write SQL by hand with safety.

## Use Cases

- A report that is difficult to write in LINQ.
- Reading a view of the database.
- Using something that only your database has.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### Three doors

| You want | Use |
|---|---|
| Objects of a table of yours | `db.Orders.FromSql($"...")` |
| Another format, such as a report | `db.Database.SqlQuery<T>($"...")` |
| To change, without receiving lines | `db.Database.ExecuteSqlAsync($"...")` |

All three take a text with `$`, and each `{value}` becomes a safe parameter.

The ones that end in `Raw` do not do this. When I joined texts with `+` in `FromSqlRaw`, the compiler gave the warning `EF1003`. Treat it as an error.

### A report

```csharp
public record CustomerRow(string Customer, int Total);

var rows = await db.Database
    .SqlQuery<CustomerRow>($"""
        SELECT "Customer", count(*)::int AS "Total"
        FROM "Orders"
        GROUP BY "Customer"
        """)
    .Where(row => row.Total > 10)
    .OrderBy(row => row.Customer)
    .Take(20)
    .ToListAsync();
```

`CustomerRow` does not need to be a table. And notice: you can continue with LINQ afterwards. EF Core puts your SQL inside a larger one, so **do not end it with a semicolon**.

The names of the columns need to match those of the class. With one letter wrong, it gave an error:

```text
The required column 'Customer' was not present in the results of a 'FromSql' operation.
```

A column **left over**, on the other hand, is ignored without a warning.

For a single value, call the column `Value`:

```csharp
var names = await db.Database
    .SqlQuery<string>($"""SELECT "Name" AS "Value" FROM "Blogs" """)
    .ToListAsync();
```

### The filters are left out

`FromSql` obeys the [global filters](global-and-named-query-filters). `SqlQuery` **does not**: it brought the deleted ones and those of another customer. In a report, write these conditions by hand.

### The name of the table cannot be a parameter

```csharp
await db.Database.ExecuteSqlAsync($"DELETE FROM {table}");
```

It gave a syntax error: a parameter is only for **values**. If the name of the table or of the column changes, choose from a list of yours, with a `switch`. Never use what the person typed.

### A view

A *view* is a query with a name, kept in the database. If you use the same report in several places, it is worth it:

```csharp
public class CustomerTotal
{
    public string Customer { get; set; } = "";
    public int Total { get; set; }
}

modelBuilder.Entity<CustomerTotal>().HasNoKey().ToView("customer_totals");
```

After that, it is used like a table: `db.Set<CustomerTotal>().Where(...)`. Create it in a [migration](ef-core-migrations-workflow), with `migrationBuilder.Sql(...)`. As it has no key, it is only for reading.

## Trade-offs

- **The compiler does not check your SQL.** If somebody renames a column, you only discover it when running. Have a test for each query, with the real database.
- **SQL by hand holds you to one database.** The `::int` above only works in PostgreSQL.
- **First try LINQ.** It is safe by default, and changes together with your classes.

## Documentation Links

- [SQL queries, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/sql-queries) (doc)
- [Keyless entity types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/keyless-entity-types) (doc)
- [What's new in EF Core 8, raw SQL queries for unmapped types, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-8.0/whatsnew#raw-sql-queries-for-unmapped-types) (doc)
- [Entity types, view mapping, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/entity-types#view-mapping) (doc)
- [Managing migrations, arbitrary changes via raw SQL, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/managing#arbitrary-changes-via-raw-sql) (doc)
