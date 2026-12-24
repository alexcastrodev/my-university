---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

I wrote a code that notes in a table every change in the products. Then I changed the products in several ways, and counted the notes:

| How I changed it | Notes |
|---|---|
| `SaveChangesAsync()` | 1 |
| `SaveChanges()`, without `Async` | **0** |
| `ExecuteUpdateAsync` and `ExecuteDeleteAsync` | **0** |

An **interceptor** is like a doorman: every change passes by him, and he writes it down. It works very well, as long as there is only one door. This lesson shows how to make one, and how to close the others.

## Use Cases

- Knowing who changed a price, and when.
- Filling in dates such as "created at" without repeating code.
- Discovering the slow queries.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with PostgreSQL 18.

### The doorman

```csharp
public class AuditInterceptor(TimeProvider clock) : SaveChangesInterceptor
{
    public override InterceptionResult<int> SavingChanges(
        DbContextEventData data, InterceptionResult<int> result)
    {
        Write(data.Context!);
        return result;
    }

    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData data, InterceptionResult<int> result, CancellationToken ct = default)
    {
        Write(data.Context!);
        return ValueTask.FromResult(result);
    }

    public override void SaveChangesFailed(DbContextErrorEventData data) => Forget(data.Context!);

    public override Task SaveChangesFailedAsync(DbContextErrorEventData data, CancellationToken ct = default)
    {
        Forget(data.Context!);
        return Task.CompletedTask;
    }

    private void Write(DbContext db)
    {
        var changes = db.ChangeTracker.Entries<Product>()
            .Where(e => e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted)
            .ToList();

        foreach (var change in changes)
            db.Add(new Audit
            {
                What = $"{change.State} {change.Entity.Name}",
                When = clock.GetUtcNow()
            });
    }

    private static void Forget(DbContext db)
    {
        foreach (var audit in db.ChangeTracker.Entries<Audit>()
                     .Where(e => e.State == EntityState.Added).ToList())
            audit.State = EntityState.Detached;
    }
}
```

```csharp
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<AuditInterceptor>();

builder.Services.AddDbContext<ShopDb>((services, options) => options
    .UseNpgsql(connectionString)
    .AddInterceptors(services.GetRequiredService<AuditInterceptor>()));
```

Whoever writes the code of the products does not need to remember anything. And the note goes in the **same transaction**: if the change is undone, the note is too.

### Door 1: the version without `Async`

They are two different methods. In my first attempt, I wrote only `SavingChangesAsync`, and `SaveChanges()` passed without a note. That is why the code above has both.

### Door 2: direct commands

`ExecuteUpdateAsync`, `ExecuteDeleteAsync` and SQL by hand go straight to the database. They do not pass by `SaveChanges`, so the doorman does not see them.

If the history is a legal requirement, it is safer to record it **in the database**, with a trigger. It sees everything, even what somebody does by hand.

### Door 3: the note of what did not happen

I changed a name to one that already existed. It gave an error. I corrected it and saved again:

```text
Modified pad       <- this one never happened
Modified pencil
```

After the error, the note continued on the list, and was saved in the next attempt. The `Forget` above solves this: when it fails, it throws away the notes.

### Who made the change?

To write down the user, the interceptor needs to be `Scoped`, as in the registration above. If it is `Singleton`, it keeps the **first** user forever, and all the changes appear in that person's name.

### Another use: slow queries

```csharp
public class SlowQueries(ILogger<SlowQueries> logger) : DbCommandInterceptor
{
    public override ValueTask<DbDataReader> ReaderExecutedAsync(
        DbCommand command, CommandExecutedEventData data, DbDataReader result, CancellationToken ct = default)
    {
        if (data.Duration > TimeSpan.FromMilliseconds(200))
            logger.LogWarning("Slow query, {Ms} ms: {Sql}",
                data.Duration.TotalMilliseconds, command.CommandText);

        return ValueTask.FromResult(result);
    }
}
```

It noted `301 ms` for a query that I made slow on purpose. It is great in production: silence in the normal case, and a warning when it matters.

### When a simpler thing solves it

- Only the creation date? Use [a default value in the database](generated-values-defaults-and-computed-columns).
- Only seeing the SQL? Use [the log](ef-core-logging-query-tags-and-diagnostics).
- Sending an e-mail when something changes? The interceptor is a bad place: if the saving fails, the e-mail has already gone. See the [outbox](transactional-outbox-inbox-and-idempotent-consumers).

## Trade-offs

- **It is invisible.** Somebody new to the project does not know that it exists. Leave it registered in an easy place, and with a test.
- **It runs at every saving.** Do not call other services there.
- **The number of a new line does not exist yet** when the doorman passes. If you need it in the note, use a `Guid` created by you.
- **Do not note passwords or personal data.** The history also needs care.

## Documentation Links

- [Interceptors, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/logging-events-diagnostics/interceptors) (doc)
- [.NET events in EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/logging-events-diagnostics/events) (doc)
- [Change detection and notifications, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/change-tracking/change-detection) (doc)
- [SaveChangesInterceptor class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.entityframeworkcore.diagnostics.savechangesinterceptor?view=efcore-10.0) (doc)
- [ExecuteUpdate and ExecuteDelete, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete) (doc)
- [Row Security Policies, PostgreSQL documentation](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) (doc)
