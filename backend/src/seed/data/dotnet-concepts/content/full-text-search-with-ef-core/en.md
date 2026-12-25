---
version: 1.2
updatedAt: 2026-12-25
---
## Objective

A site with 100 thousand articles. Someone searches for a word:

| Way | Time |
|---|---|
| `ILike(a.Body, "%framework%")` | 414 ms |
| Full-text search | **1.0 ms** |

The first reads all the articles. The second works like the index at the end of a book: for each word, a list of the pages where it appears.

And it understands words, not only letters. I searched for `correr` ("to run", in Portuguese). It found an article that says "corro" and another that says "correndo". The common way found none.

## Use Cases

- The search of a blog, a shop or a help centre.
- Ordering the results by relevance.
- Replacing a slow `Contains` in long texts.

## Deep Dive

I ran the PostgreSQL part on .NET 10.0.16 and 11.0.1, with PostgreSQL 18. The SQL Server part comes from the documentation and from the SQL that EF Core generates. I did not run it on a server.

### In PostgreSQL

The class gains a column for the search:

```csharp
public class Article
{
    public int Id { get; set; }
    public string Title { get; set; } = "";
    public string Body { get; set; } = "";
    public NpgsqlTsVector Search { get; set; } = null!;
}
```

And the model says how to fill it in:

```csharp
modelBuilder.Entity<Article>()
    .HasGeneratedTsVectorColumn(a => a.Search, "portuguese", a => new { a.Title, a.Body })
    .HasIndex(a => a.Search)
    .HasMethod("GIN");
```

The database keeps this column up to date by itself, at each change. You never write in it.

### Searching

```csharp
var found = await db.Articles
    .Where(a => a.Search.Matches(EF.Functions.WebSearchToTsQuery("portuguese", text)))
    .OrderByDescending(a => a.Search.Rank(EF.Functions.WebSearchToTsQuery("portuguese", text)))
    .Select(a => a.Title)
    .Take(20)
    .ToListAsync();
```

`Matches` filters, and `Rank` puts the best ones first. `WebSearchToTsQuery` accepts what people type:

| Typed | What it does |
|---|---|
| `tempo contra` | Has both words, in any order |
| `"contra o tempo"` | Has the exact phrase |
| `corro -café` | Has the first, and not the second |
| `framework and (` | Finds nothing, but does not fail |

The last line matters. There is another function, `ToTsQuery`, which **gave an error** with that same text. With what comes from the user, prefer `WebSearchToTsQuery`.

One detail: write the function **inside** the query, as above. Placed in a variable before, it does not work.

### What it does not find

| Search | Result |
|---|---|
| `cafe`, and the text has `Café` | Found |
| `dado`, and the text has `dados` | Found |
| `fram`, and the text has `framework` | **Nothing** |
| `de` | **Nothing** |
| `frameworks`, and the text has `framework` | **Did not find it** |

Three reasons:

- It searches for **whole words**. To show results while the person types, use `ToTsQuery("portuguese", "fram:*")`, with only letters in the text.
- Very common words, such as `de`, are ignored.
- I chose the Portuguese dictionary, and it does not know the plural of an English word. Choose the language **of the texts**.

### In SQL Server

EF Core 11 creates the index through the model:

```csharp
modelBuilder.HasFullTextCatalog("ftCatalog");

modelBuilder.Entity<Article>()
    .HasFullTextIndex(a => new { a.Title, a.Body })
    .UseKeyIndex("PK_Articles")
    .UseCatalog("ftCatalog");

modelBuilder.Entity<Article>().Property(a => a.Body).HasColumnType("nvarchar(max)");
```

The last line avoids a trap. Without it, the columns of the index become `nvarchar(450)`, and your article would have a limit of 450 characters.

To search, use `EF.Functions.FreeText(a.Body, text)`. To order by relevance, EF Core 11 has `FreeTextTable`.

In SQLite, the engine is called FTS5, and EF Core has nothing ready for it: you write the SQL.

## Trade-offs

- **The index takes up space.** With my texts of random words, it was larger than the table: 174 MB against 156 MB. In real texts, words repeat, and it tends to be smaller.
- **It does not forgive typing errors.** For `framwork`, look at the [trigram index](ef-core-functions-and-database-specific-translation) or at a separate search engine.
- **A separate search engine is one more system to take care of**, and one more copy of the data. Start with the database. See [the comparison](/system-design/system-design-concepts/full-text-and-vector-search-indexes).

## Documentation Links

- [Full-text search, SQL Server provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/full-text-search) (doc)
- [What's new in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/whatsnew) (doc)
- [FREETEXTTABLE, Transact-SQL, Microsoft Learn](https://learn.microsoft.com/en-us/sql/relational-databases/system-functions/freetexttable-transact-sql) (doc)
- [CONTAINSTABLE, Transact-SQL, Microsoft Learn](https://learn.microsoft.com/en-us/sql/relational-databases/system-functions/containstable-transact-sql) (doc)
- [Full-text search, Npgsql Entity Framework Core provider](https://www.npgsql.org/efcore/mapping/full-text-search.html) (doc)
- [SQLite FTS5 extension](https://www.sqlite.org/fts5.html) (doc)
