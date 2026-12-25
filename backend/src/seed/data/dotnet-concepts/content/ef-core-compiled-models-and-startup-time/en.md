---
version: 1.1
updatedAt: 2026-12-25
---
## Objective

When the program opens, EF Core reads your classes and draws a map of the database. This map is the **model**. With many tables, it takes time.

The compiled model leaves the map ready, inside the program. It is like printing the map at home instead of drawing it at every trip. Time until the first query, on .NET 10:

| Tables | Without | With the compiled model |
|---|---|---|
| 20 | 606 ms | 428 ms |
| 300 | 1,140 ms | **511 ms** |

The danger is in the name: a printed map does not change when the street changes. This lesson shows both sides.

## Use Cases

- A program with hundreds of tables that takes time to open.
- Functions in the cloud, which open and close all the time.
- Finding out why a new column "does not exist".

## Deep Dive

I ran it on .NET 10.0.16 and 11.0.1, with PostgreSQL 18, opening the program 6 times in each case. On .NET 11 the computer was busy, and the numbers varied more, but the gain was in the same direction.

### Generating

```bash
dotnet ef dbcontext optimize --output-dir CompiledModels --namespace Shop.CompiledModels
```

The command creates one file for each table, and a few more. With 300 tables, there were 303 files.

You do not need to change anything else. EF Core **finds the model by itself**, and `OnModelCreating` stops running. I counted: from 1 time to 0.

The gain happens only once, when the program opens. The queries after that take the same time.

### The danger: the old map

I changed the classes, and did not run the command again:

| I changed | What happened |
|---|---|
| A new property in the class | EF Core does not know that it exists |
| A new filter with `HasQueryFilter` | **The filter was ignored** |

There was no error when compiling nor when opening. The second case is serious. If the filter separates the data of [two customers](multi-tenancy-discriminator-vs-database-per-tenant), one sees the data of the other.

And there is a detail: the compiled model **does not support filters**. With one of them, the command refuses to generate:

```text
Compiled model can't be generated, because query filters are not supported.
```

But the old files stay there, and continue to be used. If you use filters, do not use a compiled model. If you already have the files, delete them.

### How not to forget

The best way is to generate at each publication, and never keep the files. Add the package `Microsoft.EntityFrameworkCore.Tasks`, and publish:

```bash
# .NET 11
dotnet publish -c Release -p:EFScaffoldModelStage=publish

# .NET 10
dotnet publish -c Release -p:EFOptimizeContext=true
```

The name changed. On .NET 11, the old one gives an error that says what to use. Both commands also turn on the preparation of the queries, which is still experimental, and give a warning about it.

If you prefer to keep the files in the repository, check in the pipeline that they are up to date:

```bash
cp -r CompiledModels /tmp/before
dotnet ef dbcontext optimize --output-dir CompiledModels --namespace Shop.CompiledModels
diff -r -I 'Guid' CompiledModels /tmp/before
```

`diff` fails if something changed. The `-I 'Guid'` ignores a line with an identifier, which is different every time.

### Is it worth it?

Measure first the time of your program until the first query. With 20 tables, I gained less than 0.2 s each time it opens. It does not pay for the risk. With hundreds of tables, or opening the program all the time, it may.

## Trade-offs

- **It does not work with filters**, and the documentation also cites *lazy loading* and other cases. See the list before.
- **It is one more step in the build**, and hundreds of generated files if you keep them.
- **It does not speed up the queries.** For that, see [how the queries are translated](query-translation-and-performance).

## Documentation Links

- [Compiled models, advanced performance topics, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/advanced-performance-topics#compiled-models) (doc)
- [Breaking changes in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/breaking-changes) (doc)
- [NativeAOT support and precompiled queries (experimental), EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/nativeaot-and-precompiled-queries) (doc)
- [dotnet ef dbcontext optimize, EF Core tools reference, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/cli/dotnet#dotnet-ef-dbcontext-optimize) (doc)
- [What's new in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/whatsnew) (doc)
