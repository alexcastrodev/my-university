---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In a common API, it is the server that decides what comes in the answer. It is a set menu. **GraphQL** is a buffet: whoever asks chooses the fields.

```graphql
{
  authors {
    name
    books { title }
  }
}
```

Very comfortable for whoever asks. For the server, there is a trap. With 100 authors, this question caused:

| How it was done | Queries in the database |
|---|---|
| The most obvious way | **101** |
| With a *DataLoader* | **2** |

In the obvious way, it looks for the authors, and then goes to the database once for **each** author, to look for the books.

## Use Cases

- Different screens (cell phone, web, partner) that need different fields of the same data.
- A screen that joins data from many places.
- Deciding whether GraphQL is worth it for you.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with Hot Chocolate 16.8. Use the version of EF Core with the same number as your .NET: by mixing 10 and 11, my application did not start (`MissingMethodException`).

### The server

```bash
dotnet add package HotChocolate.AspNetCore
dotnet add package HotChocolate.Types.Analyzers
```

```csharp
[QueryType]
public static partial class Query
{
    public static async Task<List<Author>> GetAuthorsAsync(ShopDb db, CancellationToken ct) =>
        await db.Authors.OrderBy(a => a.Name).Take(100).ToListAsync(ct);
}
```

```csharp
[assembly: Module("ShopTypes")]
```

```csharp
builder.Services.AddGraphQLServer().AddShopTypes();

var app = builder.Build();
app.MapGraphQL();
```

`GetAuthorsAsync` becomes the field `authors`. The `Module` line gives the name to the method `AddShopTypes`, which registers all your classes. In development, open `/graphql` in the browser: it has a screen to test the questions.

### The DataLoader

```csharp
[ObjectType<Author>]
public static partial class AuthorType
{
    public static async Task<Book[]> GetBooksAsync(
        [Parent] Author author, IBooksByAuthorDataLoader books, CancellationToken ct) =>
        await books.LoadAsync(author.Id, ct) ?? [];
}

internal static class Loaders
{
    [DataLoader]
    public static async Task<ILookup<int, Book>> GetBooksByAuthorAsync(
        IReadOnlyList<int> authorIds, ShopDb db, CancellationToken ct) =>
        (await db.Books.Where(b => authorIds.Contains(b.AuthorId)).ToListAsync(ct))
        .ToLookup(b => b.AuthorId);
}
```

Imagine a waiter. Without it, he goes to the kitchen for each customer. With it, he writes down all the orders of the table and goes **once**. The package creates `IBooksByAuthorDataLoader` from the name of your method.

Make one for each relation between tables.

### Errors come with a 200

I made a field throw an exception:

```json
{
  "errors": [ { "message": "Unexpected Execution Error", "path": ["promotion"] } ],
  "data": { "authors": [ { "name": "Ana" } ], "promotion": null }
}
```

The status was **200**: a part worked. If your monitoring only looks at the status, it will never see these errors. Look at the `errors` field too. The original message did not leak.

A field that does not exist gives a 400, before touching the database.

### Exaggerated questions

An author has books, which have an author, who has books... Somebody can write this 50 times. Hot Chocolate comes with protections turned on:

- **cycles**: my question that went back and forth was refused with 400, with **zero** queries in the database;
- **cost**: each field is worth points, and there is a maximum.

But the cost only knows the size of a list if you say it. Never return a list without a limit: in the example, there is a `Take(100)`. For large lists, use `[UseConnection]`, which delivers in pages.

### Who can see it?

There is a single address, `/graphql`, so protecting by route is not enough. Protect by field, with the attribute `[Authorize]` of `HotChocolate.Authorization`, and not that of ASP.NET Core.

And be careful when returning the class of the database: **all** the fields of it can be asked for. If there is a `Password` there, it will appear.

## Trade-offs

- **For one application with one screen, a common API is simpler.** In a test on .NET 10, a route made for the screen answered 1,201 bytes with 1 query, and GraphQL, 1,657 bytes with 2.
- **A common HTTP cache does not help.** All the questions go to the same address.
- **You lose control of the queries**: whoever asks can invent a combination that you never tested. If only your applications use it, accept only registered questions (*persisted operations*).

## Documentation Links

- [DataLoader, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/fetching-data/batching/dataloader) (doc)
- [Projections, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/fetching-data/projections) (doc)
- [Pagination, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/fetching-data/pagination) (doc)
- [Subscriptions, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/defining-a-schema/subscriptions) (doc)
- [Cost analysis, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/security/cost-analysis) (doc)
- [Authorization, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/security/authorization) (doc)
- [Persisted operations, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/performance/trusted-documents) (doc)
- [ChilliCream License 1.0, ChilliCream](https://chillicream.com/licensing/chillicream-license) (doc)
- [Hot Chocolate repository, GitHub](https://github.com/ChilliCream/graphql-platform) (doc)
