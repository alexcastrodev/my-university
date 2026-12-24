---
version: 1.2
updatedAt: 2026-12-24
title: "Interceptors, eventos e auditoria no EF Core"
summary: "Um produto foi apagado, e o histórico não registrou nada. Como registrar quem mudou o quê no EF Core, e as três portas por onde uma mudança escapa."
---
## Objective

Escrevi um código que anota em uma tabela toda mudança nos produtos. Depois mudei os produtos de vários jeitos, e contei as anotações:

| Como mudei | Anotações |
|---|---|
| `SaveChangesAsync()` | 1 |
| `SaveChanges()`, sem `Async` | **0** |
| `ExecuteUpdateAsync` e `ExecuteDeleteAsync` | **0** |

Um **interceptor** é como um porteiro: toda mudança passa por ele, e ele anota. Funciona muito bem, desde que haja uma porta só. Esta lição mostra como fazer um, e como fechar as outras.

## Use Cases

- Saber quem mudou um preço, e quando.
- Preencher datas como "criado em" sem repetir código.
- Descobrir as consultas lentas.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### O porteiro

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

Quem escreve o código dos produtos não precisa lembrar de nada. E a anotação vai na **mesma transação**: se a mudança é desfeita, a anotação também é.

### Porta 1: a versão sem `Async`

São dois métodos diferentes. Na minha primeira tentativa, escrevi só o `SavingChangesAsync`, e o `SaveChanges()` passou sem anotação. Por isso o código acima tem os dois.

### Porta 2: os comandos diretos

`ExecuteUpdateAsync`, `ExecuteDeleteAsync` e SQL à mão vão direto ao banco. Eles não passam pelo `SaveChanges`, então o porteiro não os vê.

Se o histórico é uma exigência legal, é mais seguro registrar **no banco**, com um gatilho (*trigger*). Ele vê tudo, até o que alguém faz à mão.

### Porta 3: a anotação do que não aconteceu

Mudei um nome para um que já existia. Deu erro. Corrigi e salvei de novo:

```text
Modified pad       <- esta nunca aconteceu
Modified pencil
```

Depois do erro, a anotação continuou na lista, e foi salva na tentativa seguinte. O `Forget` acima resolve isso: quando falha, ele joga fora as anotações.

### Quem fez a mudança?

Para anotar o usuário, o interceptor precisa ser `Scoped`, como no registro acima. Se for `Singleton`, ele guarda o **primeiro** usuário para sempre, e todas as mudanças aparecem no nome dessa pessoa.

### Outro uso: consultas lentas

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

Ele anotou `301 ms` para uma consulta que deixei lenta de propósito. É ótimo em produção: silêncio no caso normal, e um aviso quando importa.

### Quando algo mais simples resolve

- Só a data de criação? Use [um valor padrão no banco](generated-values-defaults-and-computed-columns).
- Só ver o SQL? Use [o log](ef-core-logging-query-tags-and-diagnostics).
- Mandar um e-mail quando algo muda? O interceptor é um lugar ruim: se a gravação falha, o e-mail já foi. Veja a [outbox](transactional-outbox-inbox-and-idempotent-consumers).

## Trade-offs

- **Ele é invisível.** Alguém novo no projeto não sabe que existe. Deixe-o registrado em um lugar fácil, e com um teste.
- **Ele roda a cada gravação.** Não chame outros serviços ali.
- **O número de uma linha nova ainda não existe** quando o porteiro passa. Se precisa dele na anotação, use um `Guid` criado por você.
- **Não anote senhas nem dados pessoais.** O histórico também precisa de cuidado.

## Documentation Links

- [Interceptors, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/logging-events-diagnostics/interceptors) (doc)
- [.NET events in EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/logging-events-diagnostics/events) (doc)
- [Change detection and notifications, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/change-tracking/change-detection) (doc)
- [SaveChangesInterceptor class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.entityframeworkcore.diagnostics.savechangesinterceptor?view=efcore-10.0) (doc)
- [ExecuteUpdate and ExecuteDelete, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete) (doc)
- [Row Security Policies, PostgreSQL documentation](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) (doc)
