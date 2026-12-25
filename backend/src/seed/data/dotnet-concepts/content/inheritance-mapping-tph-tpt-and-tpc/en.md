---
version: 1.1
updatedAt: 2026-12-25
---
## Objective

In C#, a card payment **is** a payment, with something more:

```csharp
public abstract class Payment { public int Id { get; set; } public decimal Amount { get; set; } }
public class CardPayment : Payment { public string Last4 { get; set; } = ""; }
public class PixPayment : Payment { public string Key { get; set; } = ""; }
```

A database only knows tables. Think of a drawer of documents: do you put everything in the same folder, with some fields empty, or a folder for each type? EF Core has three answers. This lesson shows each one, with the time, and when to use it.

## Use Cases

- Payments, notifications or employees of several types.
- Deciding how to store a family of classes.
- Reading a table that has a `Discriminator` column.

## Deep Dive

I ran it on .NET 10.0.16 and 11.0.1, with PostgreSQL 18, and 100 thousand payments of 4 types.

### First, a danger

EF Core does not look for the child classes. I registered only `Payment`, which in this test was not `abstract`, and saved a card:

```csharp
modelBuilder.Entity<Payment>();   // the card was not registered

db.Add(new CardPayment { Amount = 10, Last4 = "4242" });
await db.SaveChangesAsync();      // no error
```

It saved. When I read it back, it was a simple `Payment`. The `Last4` was **lost**, without any warning. Register each child class, with `modelBuilder.Entity<CardPayment>()` or a `DbSet`.

### The three ways

| | TPH | TPT | TPC |
|---|---|---|---|
| Idea | One table for everything | One for the common part, and one for each type | One complete table for each type |
| `Last4` can be required in the database | Not directly | Yes | Yes |
| Reading all types | One table | Joins all of them | Joins all of them |
| Another table can point to `Payment` | Yes | Yes | **No** |

And the time, on .NET 11:

| Search | TPH | TPT | TPC |
|---|---|---|---|
| The first 50, of any type | 0.6 ms | 1.1 ms | 0.4 ms |
| The 999 largest, of any type | 4.9 ms | **9.2 ms** | 3.9 ms |
| One type, by a field without an index | 4.7 ms | 1.3 ms | 0.9 ms |

The last line looks bad for TPH, but it is only the lack of an index. With an index on `Last4`, the three took less than 1 ms.

### Start with TPH

It is the default, and the documentation of EF Core also recommends starting with it. There is a column that says the type of each line. Give it a clear name and values:

```csharp
modelBuilder.Entity<Payment>()
    .HasDiscriminator<string>("Kind")
    .HasValue<CardPayment>("card")
    .HasValue<PixPayment>("pix");
```

Why choose the values? By default, EF Core saves **the name of the class**. I simulated the renaming of a class, and the reading failed:

```text
No discriminators matched the discriminator value 'OldCard'.
```

With `"card"` chosen by you, the class can change its name at will.

The columns of each type accept null, because a Pix has no `Last4`. To make the database require it only from cards, add a rule:

```csharp
modelBuilder.Entity<Payment>().ToTable(t => t.HasCheckConstraint(
    "card_needs_last4", """
    "Kind" <> 'card' OR "Last4" IS NOT NULL
    """));
```

I tried to save a card without `Last4` with SQL by hand, and the database refused it.

### When to use the others

**TPT** has the cleanest tables, and is the slowest when reading all the types: with 4 types, there are 4 joins. It makes sense when the tables already exist like that.

**TPC** is good when you almost always search for only one type. The price is that no table can point to "any payment". I created a refund for payment 999, which does not exist, and the database **accepted** it.

## Trade-offs

- **Many types with many fields of their own** make TPH a wide table, full of empty columns. Then compare with TPC.
- **Changing the way later is a migration with data being moved.** Decide before having millions of lines.
- **Perhaps you do not need inheritance.** If only one field changes, a `Type` column is enough.

## Documentation Links

- [Inheritance, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/inheritance) (doc)
- [Modeling for performance, inheritance mapping, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/modeling-for-performance#inheritance-mapping) (doc)
- [What's new in EF Core 7, table-per-concrete-type mapping, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-7.0/whatsnew#table-per-concrete-type-tpc-inheritance-mapping) (doc)
- [SQLite EF Core database provider limitations, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/limitations) (doc)
- [What's new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
