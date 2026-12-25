---
version: 1.2
updatedAt: 2026-12-25
---
## Objective

It is common to use SQLite in the tests, because it is quick and needs no installation, and PostgreSQL in production. EF Core accepts both with the same code. But the same code did not give the same result:

| What I did | SQLite | PostgreSQL |
|---|---|---|
| Save `DateTime.Now` | Saved | **Error** |
| Save 9 letters in a field with a limit of 5 | Saved | **Error** |
| Save the price `1.005`, with 2 decimal places | `1.005` | `1.01` |
| `StartsWith("AL")`, with `Alice` and `alice` | Found 2 | Found 0 |
| Order by a `DateTimeOffset` | **Error** | Worked |
| Two people change the same line | The first change **disappeared** | Error, as it should |
| Text in a number column, by SQL | Accepted | **Error** |
| The `Guid` key that EF Core creates | Random | In order of time |

It is like learning to drive in a video game. The rules look the same, until the first real corner.

## Use Cases

- Choosing the database for the tests.
- Changing the database of a system.
- Understanding an error that only happens in production.

## Deep Dive

I ran it on .NET 10.0.16 and 11.0.1, with PostgreSQL 18 and SQLite. I did not run it on SQL Server. What I say about it comes from the documentation.

### Dates

PostgreSQL only accepts dates in UTC, that is, without the time zone of the place:

```text
Cannot write DateTime with Kind=Local, only UTC is supported.
```

SQLite accepts anything, and forgets what it was: a date saved as UTC came back as `Unspecified`.

The rule that works in both:

```csharp
order.CreatedAt = DateTime.UtcNow;   // and not DateTime.Now
```

Convert to the time of the user only when showing it on the screen.

### Text

In PostgreSQL, upper and lower case are different in every search. In SQLite, it depends on the method: `StartsWith` ignores the difference, and `Contains` does not. In SQL Server, the common installation ignores it in everything.

If the search should ignore the difference, say so in the code. See [how to search for text](ef-core-functions-and-database-specific-translation).

### Limits and numbers

`HasMaxLength(5)` and `HasPrecision(18, 2)` are only **a suggestion** for SQLite. It saves what comes. In PostgreSQL, a long text gives an error, and a number is rounded.

So check the input before the database, in the validation of the page or of the API.

### Two people at the same time

I read the same product twice, with stock 10. Each one took 1, and both saved. The right result is 8.

- PostgreSQL refused the second one, with `DbUpdateConcurrencyException`.
- SQLite accepted both, and the stock was **9**. One sale disappeared.

The code was the same, with `IsRowVersion()`. PostgreSQL has a version number in each line, which it changes by itself. SQLite does not, and does not warn you. See [transactions and concurrency](transactions-and-optimistic-concurrency).

### Changing a table

PostgreSQL and SQL Server change the type of a column with one command. SQLite cannot do it. EF Core then creates a new table, copies everything, and deletes the old one. In a small file you do not notice.

### So, what to use in the tests?

**The same database as production**, in a container that the test itself opens. It takes a few seconds the first time, and catches all the lines of that table.

SQLite is still excellent for what it was made for: an application on the phone, a program on the computer, a small site. In that case, it is also your production database, and the tests with it are right.

## Trade-offs

- **A container needs Docker** on each machine, and in the pipeline.
- **Tests of pure rules do not need any database.** Leave the database for those that save and search.
- **Code that works in any database** gives up the best of each one. Only seek this if you really have more than one in production.

## Documentation Links

- [Collations and case sensitivity, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/miscellaneous/collations-and-case-sensitivity) (doc)
- [SQLite database provider limitations, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/limitations) (doc)
- [Microsoft SQL Server database provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/) (doc)
- [Collations and case sensitivity, Npgsql Entity Framework Core provider](https://www.npgsql.org/efcore/misc/collations-and-case-sensitivity.html) (doc)
- [Date and time handling, Npgsql documentation](https://www.npgsql.org/doc/types/datetime.html) (doc)
- [Collation support, PostgreSQL documentation](https://www.postgresql.org/docs/current/collation.html) (doc)
