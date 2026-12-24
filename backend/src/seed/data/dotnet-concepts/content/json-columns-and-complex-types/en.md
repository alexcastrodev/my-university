---
version: 1.3
updatedAt: 2026-12-24
---
## Objective

A customer has an address and some phones. Do you need three tables for this? No. You can keep all of it together, in the line of the customer.

There are two ways: open it in columns, or put it inside a single one, in JSON. It is the difference between a drawer with dividers and a box: in the box anything fits, but nobody checks what you put in it.

I tested the "nobody checks", with the address in JSON. In the database there was `{"Town": "z", "Street": "s"}`, saved by an old version, and the class now has `City`:

```text
City = null
```

No error. And `City` was a `string` that "never" is empty.

## Use Cases

- An address, a period, an amount with the currency.
- A short list that only makes sense together with its owner.
- Settings that vary a lot from one customer to another.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### The classes

```csharp
public class Person
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public Address Address { get; set; } = new();
    public List<Phone> Phones { get; set; } = [];
}

public class Address
{
    public string Street { get; set; } = "";
    public string City { get; set; } = "";
}

public class Phone
{
    public string Number { get; set; } = "";
}
```

`Address` and `Phone` do not have an `Id`. They do not exist alone: they are part of the person. EF Core calls this a **complex type**.

### The two ways

```csharp
modelBuilder.Entity<Person>(person =>
{
    person.ComplexProperty(p => p.Address);
    person.ComplexCollection(p => p.Phones, phones => phones.ToJson());
});
```

- `Address`, without anything else: becomes common columns, `Address_Street` and `Address_City`;
- `Phones`, with `ToJson()`: becomes **one** column, with the whole list inside. For a list, it has to be like this.

I recommend: columns for what is fixed, and JSON for lists and for what varies.

### Searching inside

```csharp
await db.People.Where(p => p.Address.City == "Porto").ToListAsync();
```

The code is the same for the two ways. I measured it with 300,000 people, once with the address in JSON (`person.ComplexProperty(p => p.Address, a => a.ToJson())`) and once in columns:

| | JSON | Column |
|---|---|---|
| Without an index | 16 ms | 13 ms |
| With an index | 1.3 ms | 1.3 ms |

So JSON is **not** slow for searching, as long as there is an index. It is created in a [migration](ef-core-migrations-workflow), for each field that you search for:

```sql
CREATE INDEX ix_people_city ON "People" (("Address" ->> 'City'));
```

### Changing one phone rewrites all of them

I put 1,000 phones in a person, and changed one. EF Core sent the **whole list**, 18,000 letters.

With 5 phones, it does not matter. With a list that grows forever, such as the messages of a conversation, make a table.

### Changing in bulk

```csharp
await db.People
    .Where(p => p.Name == "Ana")
    .ExecuteUpdateAsync(set => set.SetProperty(p => p.Address.City, "Porto"));
```

It also works inside the JSON.

### Before renaming

In a common column, the [migration](ef-core-migrations-workflow) renames for you. Inside the JSON, it **does not touch anything**. You need to correct the old lines:

```sql
UPDATE "People"
SET "Address" = ("Address" - 'Town') || jsonb_build_object('City', "Address" -> 'Town')
WHERE "Address" ? 'Town';
```

The same goes for a new required field: the old lines do not have it, and it comes as `null`.

## Trade-offs

- **Is it searched for by itself, or do others point to it? Make a table.** A product cannot live inside the JSON of an order.
- **The database does not check the inside of the JSON.** There is no type, no limit, no link to another table.
- **There is an older way, `OwnsOne`.** It still works, but prefer the complex type: the documentation recommends it since EF Core 10.
- **A list of texts or numbers does not need any of this**: `List<string>` already works alone.

## Lab

In this lab you store value objects and lists in JSON columns with EF Core 10 complex types, query inside the document and change one member of it, both with a single statement and through change tracking. You receive the `Customer` entity and the `ShopDbContext` with nothing mapped, and the queries in `CustomerQueries` throw `NotImplementedException`. The core idea is to see that without the mapping `Address` becomes nothing useful, and that with it EF translates filters on JSON members into SQL and knows how to update a piece of the document.

**The scenario**

A customer has a required address, an optional billing address, a list of shipping addresses and a list of tags.

- `Customer.cs`: `Customer` (`Address`, `Billing?`, `Shipping` as `List<Address>`, `Tags` as `List<string>`) and the `record Address(Street, City, Country)`.
- `ShopDbContext.cs`: `OnModelCreating` with the mapping `TODO`s.
- `CustomerQueries.cs`: the queries and updates to implement.

The tests run on in-memory SQLite, seed three customers (Ana, Bruno, Clara) and inspect the stored JSON with `json_extract`. Notice that `Tags` needs no configuration: find out why (it is a collection of primitives).

**What you will do, step by step**

1. **Map the complex types (TODO-00 to TODO-02).** In `OnModelCreating`, map `Address` as a complex property stored in one JSON column, do the same for the optional `Billing`, and map `Shipping` as a complex collection in a JSON column.
2. **Filter inside the JSON (TODO-03).** In `NamesByCityAsync`, return, ordered, the names of customers whose `Address.City` equals the requested city.
3. **Primitive collection (TODO-04).** In `NamesWithTagAsync`, filter customers whose `Tags` list contains the tag.
4. **Complex collection (TODO-05).** In `NamesShippingToAsync`, use `Shipping.Any(...)` to find customers with at least one shipping address in the country.
5. **Change through tracking (TODO-06).** In `MoveAsync`, load the customer, replace the `Address` with a copy that has the new city (it is a record) and call `SaveChanges`.
6. **Change in bulk (TODO-07).** In `AppendToCityAsync`, write one `ExecuteUpdate` that appends a suffix to `Address.City` of every customer in the country, without loading entities, and return the affected row count.

**How you know you are done**

`dotnet test` is green. You should be able to explain the difference between replacing the whole complex value (TODO-06) and updating one member inside the document (TODO-07), and why the query by city does not load any customer into memory to filter.

**Optional challenges**

- **TODO-08:** update `Shipping[0].City` in bulk without creating elements for customers with an empty list (without that filter SQLite creates a half-empty element).
- **TODO-09:** read the stored JSON text of an address with raw SQL (`Database.SqlQuery<string>`, with the column aliased as `Value`).

**Prerequisites:** basic EF Core and LINQ, C# records and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The tests use in-memory SQLite. Each query method throws `NotImplementedException` with a `TODO-NN` comment and, without the mapping, the read and write tests also fail, so the list of red tests is your checklist.

## Documentation Links

- [Complex types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/complex-types) (doc)
- [What's new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
- [What's new in EF Core 8, primitive collections, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-8.0/whatsnew#primitive-collections) (doc)
- [ExecuteUpdate and ExecuteDelete, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete) (doc)
- [Owned entity types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/owned-entities) (doc)
- [JSON data type, SQL Server, Microsoft Learn](https://learn.microsoft.com/en-us/sql/t-sql/data-types/json-data-type) (doc)
- [JSON mapping, Npgsql EF Core provider](https://www.npgsql.org/efcore/mapping/json.html) (doc)
- [SQLite EF Core database provider limitations, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/limitations) (doc)
