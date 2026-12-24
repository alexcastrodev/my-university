---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

```csharp
product.Tags.Add("b");
await db.SaveChangesAsync();
```

I did this with three products. The only difference was the way of keeping the list in the database:

| Way | What was in the database |
|---|---|
| Converter, without a comparer | **a** (the "b" was lost) |
| Converter with a comparer | a, b |
| Without a converter | a, b |

A **converter** is a translator: in your code there is an `Email`, and in the database there is a text. It translates on the way there and on the way back.

It is very useful. But a translator only repeats words. He does not know how to compare, sort or look inside for you. This is where the errors come from.

## Use Cases

- Preventing somebody from passing the number of the customer where the one of the product was expected.
- Always keeping the e-mail in lower case.
- Keeping an `enum` in the database.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### Your types, in one place

```csharp
public readonly record struct ProductId(Guid Value)
{
    public static ProductId New() => new(Guid.CreateVersion7());
}

public readonly record struct Email(string Text);

public class ProductIdConverter()
    : ValueConverter<ProductId, Guid>(id => id.Value, value => new ProductId(value));

public class EmailConverter()
    : ValueConverter<Email, string>(email => email.Text.ToLowerInvariant(), text => new Email(text));
```

```csharp
protected override void ConfigureConventions(ModelConfigurationBuilder builder)
{
    builder.Properties<ProductId>().HaveConversion<ProductIdConverter>();
    builder.Properties<Email>().HaveConversion<EmailConverter>();
}
```

With this, every `Email` of every table is translated. I saved `Ana@X.com`, and searched for `ANA@x.COM`: it found it, because the search also passes by the translator.

And the `ProductId`? With common numbers, `Pay(customerId, productId)` accepts the two exchanged, and nobody notices. With types, **the compiler does not let you**.

### The list that lost the tag

To know what changed, EF Core compares the current value with a copy. Without knowing how to copy your list, it keeps **the same one**. So it compares the list with itself, and concludes: "nothing changed".

The solution is to teach it to compare and to copy:

```csharp
builder.Property(p => p.Tags).HasConversion(
    tags => string.Join(",", tags),
    text => text.Split(',', StringSplitOptions.RemoveEmptyEntries).ToList(),
    new ValueComparer<List<string>>(
        (a, b) => a!.SequenceEqual(b!),
        tags => tags.Aggregate(0, (hash, tag) => HashCode.Combine(hash, tag)),
        tags => tags.ToList()));
```

But for lists of texts or numbers, there is something better: **do not write a converter**. EF Core already keeps them alone, and does not make this mistake. That was the third line of the table.

And types that do not change, such as `record struct`, do not have this problem.

### The `enum` as text

```csharp
builder.Property(o => o.Status).HasConversion<string>();
```

It is easy to read in the database. But look at what happens with `New, Paid, Shipped, Delivered`:

| | Expected | Received |
|---|---|---|
| Sort | New, Paid, Shipped, Delivered | **Delivered, New, Paid, Shipped** |
| `Status >= Paid` | Paid, Shipped, Delivered | **Paid, Shipped** |

The database compares the **letters**. `Delivered` starts with D, and was left out.

If you are going to sort or compare, keep it as a number (it is the default). If you want text, compare with `==`, or with a list: `wanted.Contains(o.Status)`.

### Looking inside does not work

```csharp
db.Customers.Where(c => c.Email.Text.Contains("x"))
```

It gives the error "could not be translated". For the database it is only a text, and it does not know `.Text`. If you need to search for the parts, use a [complex type](json-columns-and-complex-types), which keeps each part in a column.

### The number that came as zero

With `int` or `Guid`, EF Core generates the key alone. With a type of yours, it did not:

```text
ProductId { Value = 00000000-0000-0000-0000-000000000000 }
```

The first product is saved with this. The second gives an error. Create the number yourself, in the constructor: `Id = ProductId.New()`.

## Trade-offs

- **Types for the keys cost code.** You also need to teach them to the JSON of the API and to the routes. They are worth it in a large system, with many keys that are easy to mix up.
- **An empty value does not pass by the converter.** `null` in the database is `null` in the code, always.
- **Changing a converter does not change what is already saved.** The old lines stay in the old format. Make a [migration](ef-core-migrations-workflow).

## Documentation Links

- [Value conversions, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/value-conversions) (doc)
- [Value comparers, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/value-comparers) (doc)
- [Model bulk configuration, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/bulk-configuration) (doc)
- [What's new in EF Core 7, value generation for guarded keys, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-7.0/whatsnew) (doc)
- [SQLite value generation, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/value-generation) (doc)
- [Parameter binding in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding?view=aspnetcore-10.0) (doc)
