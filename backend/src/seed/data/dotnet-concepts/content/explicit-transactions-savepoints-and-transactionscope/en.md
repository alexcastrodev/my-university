---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Ana has 100 and Bia has 100. The program transfers 30: it takes them from Ana, saves, gives them to Bia, saves. I made it fall between the two:

| | Ana | Bia | Total |
|---|---|---|---|
| Two separate `SaveChangesAsync` | 70 | 100 | **170** |
| Inside a transaction | 100 | 100 | 200 |

A transaction is like signing a contract of purchase and sale: either both sides sign, or it is worth nothing. There is no half contract.

The best solution, whenever possible, is simpler: change the two and call `SaveChangesAsync` **once**. It is already a transaction. This lesson is for when one is not enough.

## Use Cases

- Two `SaveChangesAsync` that need to be worth together.
- Joining EF Core with SQL written by hand.
- A rule that looks at several lines, such as "the total cannot be negative".

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### Opening and confirming

```csharp
await using var transaction = await db.Database.BeginTransactionAsync();

ana.Balance -= 30;
await db.SaveChangesAsync();

bia.Balance += 30;
await db.SaveChangesAsync();

await transaction.CommitAsync();
```

If an error happens before `CommitAsync`, everything is undone. You do not need a `catch`: the `await using` takes care of it. The commands with `ExecuteSqlAsync` in the same `db` also take part.

### When you have retries turned on

With `EnableRetryOnFailure`, the code above gave an error:

```text
The configured execution strategy 'NpgsqlRetryingExecutionStrategy'
does not support user-initiated transactions.
```

It makes sense: to repeat, EF Core needs to have the **whole** work, and not only the last command. Deliver it whole:

```csharp
var strategy = db.Database.CreateExecutionStrategy();
await strategy.ExecuteAsync(async () =>
{
    db.ChangeTracker.Clear();
    await using var transaction = await db.Database.BeginTransactionAsync();

    await TransferAsync(db);

    await transaction.CommitAsync();
});
```

This block can run more than once. So leave e-mails and calls to other systems **outside** it.

### Do not keep the database waiting

I opened a transaction, changed Ana, and waited 3 seconds. Another request tried to change Ana, and waited **3,003 ms**.

Whoever changes a line holds it until the end. So: do the slow things (calling another service, waiting for the person) **before** opening the transaction.

### The rule that a transaction does not guarantee

Rule: the two accounts together cannot be negative. Two people withdraw 150 at the same time, each from one account. Both look: "there are 200, I can".

| Level | Result |
|---|---|
| `ReadCommitted` (default) | -50 and -50: **broke the rule** |
| `RepeatableRead` | -50 and -50: **broke the rule** |
| `Serializable` | One passed, the other received an error |

```csharp
await using var transaction =
    await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
```

`Serializable` guarantees the result as if they had run one after the other. The price: one of them receives the error `40001`, and you need to **repeat everything**, reading again. The strategy above does this. To know each level better, see [isolation levels](/system-design/system-design-concepts/transactions-acid-and-isolation-levels).

### An error in the middle

I saved Carla. Then I tried another Ana, which already exists, and it gave an error. The transaction **continued alive**: I saved Duda, confirmed, and Carla and Duda were there.

This works because EF Core puts a *savepoint* before each `SaveChangesAsync`, like a save point in a game. But the object with the error stays in the list: use `db.ChangeTracker.Clear()` before continuing.

### `TransactionScope`: be careful

It is an older way, which covers everything that is inside a block. With `await`, the common form does not work:

```csharp
using var scope = new TransactionScope();
```

I ran it without confirming at the end, so nothing should have been saved. The result changed each time: once it **saved**, another time it gave an error, and another time it spoiled a later query, which had nothing to do with it.

If you really need it, use this one:

```csharp
using var scope = new TransactionScope(
    TransactionScopeOption.Required,
    new TransactionOptions { IsolationLevel = System.Transactions.IsolationLevel.ReadCommitted },
    TransactionScopeAsyncFlowOption.Enabled);

await db.SaveChangesAsync();

scope.Complete();
```

Without the options, the level is `Serializable`, which almost nobody expects.

## Trade-offs

- **One `SaveChangesAsync` is better than a transaction**, when it solves it.
- **A larger level is not "better".** It gives more errors to repeat. Use it only where there is a rule to protect.
- **A transaction does not cover the outside.** An e-mail sent does not come back. For this, see the [outbox](transactional-outbox-inbox-and-idempotent-consumers).
- **For a simple counter, you do not need any of this**: see [optimistic concurrency](transactions-and-optimistic-concurrency).

## Documentation Links

- [Transactions, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/transactions) (doc)
- [Connection resiliency, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/miscellaneous/connection-resiliency) (doc)
- [TransactionScope class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.transactions.transactionscope?view=net-10.0) (doc)
- [Transactions in Microsoft.Data.Sqlite, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/data/sqlite/transactions) (doc)
- [Transaction locking and row versioning guide, SQL Server, Microsoft Learn](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-locking-and-row-versioning-guide?view=sql-server-ver17) (doc)
- [Transaction Isolation, PostgreSQL documentation](https://www.postgresql.org/docs/current/transaction-iso.html) (doc)
