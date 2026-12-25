---
version: 1.1
updatedAt: 2026-12-25
---
## Objective

A shop has the product `Café Preto`. I searched for it in five ways:

| Search | Found? |
|---|---|
| `p.Name.Contains("café")` | **No** |
| `p.Name.ToLower().Contains("café")` | Yes |
| `EF.Functions.ILike(p.Name, "%café%")` | Yes |
| `EF.Functions.ILike(p.Name, "%cafe%")` | **No** |
| The same `ILike`, with `Unaccent` | Yes |

EF Core translates your C# into SQL, and who compares the text is the **database**, with its own rules. It is like speaking through an interpreter: the idea arrives, but the details follow the other language.

This lesson shows how to say exactly what you want.

## Use Cases

- The search box of a page.
- A search that works on your machine and fails in production.
- Using a function that only your database has.

## Deep Dive

I ran it on .NET 10.0.16 and 11.0.1, with PostgreSQL 18. In SQL Server and in SQLite the rules for upper case are different, so test in the same database as production.

### Upper case and accents

In PostgreSQL, `Contains` and `==` differentiate `Café` from `café`. `ILike` does not. The `I` is for *insensitive*.

People type without accents. To accept both, remove them from the two sides:

```csharp
db.Products.Where(p => EF.Functions.ILike(
    EF.Functions.Unaccent(p.Name),
    EF.Functions.Unaccent("%cafe%")));
```

`Unaccent` needs the extension of the same name, which appears below.

### The special characters

In `ILike`, `%` means "anything" and `_` means "any letter". If the user types one of them, the search changes:

| The user typed `50%` | Result |
|---|---|
| Text placed directly | `50% Off`, **`500 Bags`** |
| Text cleaned | `50% Off` |

It is not an attack, because the text goes as a parameter. It is only a wrong answer. Clean it before:

```csharp
public static class Search
{
    public static string Contains(string text) =>
        "%" + text.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
}
```

```csharp
var found = await db.Products
    .Where(p => EF.Functions.ILike(p.Name, Search.Contains(text), "\\"))
    .ToListAsync();
```

The common `Contains` already does this for you.

And an empty text finds **everything**. Decide what your page does in that case.

### The index

I put 300 thousand products in the table:

| Search | Without an index | Common index | Right index |
|---|---|---|---|
| `Contains` | 16 ms | 16 ms | **0.4 ms** |
| `ILike` with `%` at both ends | 65 ms | not measured | **0.4 ms** |
| `StartsWith` | 8.5 ms | 8.5 ms | **0.8 ms** |

The common index helped in none of them. A telephone list in alphabetical order does not help to find who has "silva" in the middle of the name. Each search needs its type:

```csharp
modelBuilder.HasPostgresExtension("pg_trgm");
modelBuilder.HasPostgresExtension("unaccent");

// For Contains and ILike
modelBuilder.Entity<Product>()
    .HasIndex(p => p.Name)
    .HasMethod("gin")
    .HasOperators("gin_trgm_ops");

// For StartsWith
modelBuilder.Entity<Product>()
    .HasIndex(p => p.Code)
    .HasOperators("text_pattern_ops");
```

The first one cuts the text into pieces of 3 letters. It took 37 MB, and the common one 19 MB. For the text of articles, use [full-text search](full-text-search-with-ef-core).

### Your C# methods

EF Core only knows how to translate what it knows. A method of yours inside `Where` gives an error:

```text
The LINQ expression ... could not be translated.
```

But in the last `Select` it works, because it runs in your program, with what the database returned.

If the database has the function that you need, present it to EF Core, inside the `DbContext`:

```csharp
[DbFunction("initcap", IsBuiltIn = true)]
public static string InitCap(string text) => throw new NotSupportedException();
```

```csharp
db.Products.Where(p => ShopDb.InitCap(p.Name) == "Café Preto");
```

The body never runs. It only exists so the C# compiles.

## Trade-offs

- **`EF.Functions` ties you to the database.** `ILike` only exists in PostgreSQL. It is an acceptable price, but keep these queries together.
- **Each index makes the writing a little slower.** Create only those of the searches that people really do.
- **A random order reads the whole table.** `OrderBy(p => EF.Functions.Random())` took 23 ms to choose 3 out of 300 thousand. It is good for small tables.

## Documentation Links

- [Function mappings, SQLite provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/functions) (doc)
- [Function mappings, SQL Server provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/functions) (doc)
- [User-defined function mapping, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/user-defined-function-mapping) (doc)
- [DbFunctionsExtensions.Like, API reference, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.entityframeworkcore.dbfunctionsextensions.like) (doc)
- [DbFunctionsExtensions.Random, API reference, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.entityframeworkcore.dbfunctionsextensions.random) (doc)
- [How queries work, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/how-query-works) (doc)
- [Client vs. server evaluation, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/client-eval) (doc)
- [What's new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
- [Translations, Npgsql Entity Framework Core provider](https://www.npgsql.org/efcore/mapping/translations.html) (doc)
