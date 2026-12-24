---
version: 1.2
updatedAt: 2026-12-24
title: "Transações explícitas, savepoints e TransactionScope"
summary: "O programa caiu no meio de uma transferência, e 30 do dinheiro sumiram. Como juntar vários passos em uma transação, e as surpresas de fazer isso."
---
## Objective

Ana tem 100 e Bia tem 100. O programa transfere 30: tira de Ana, salva, dá a Bia, salva. Eu o fiz cair entre os dois:

| | Ana | Bia | Total |
|---|---|---|---|
| Dois `SaveChangesAsync` separados | 70 | 100 | **170** |
| Dentro de uma transação | 100 | 100 | 200 |

Uma transação é como assinar um contrato de compra e venda: ou os dois lados assinam, ou não vale nada. Não existe meio contrato.

A melhor solução, sempre que possível, é mais simples: mude os dois e chame o `SaveChangesAsync` **uma vez**. Ele já é uma transação. Esta lição é para quando um não basta.

## Use Cases

- Dois `SaveChangesAsync` que precisam valer juntos.
- Juntar o EF Core com SQL escrito à mão.
- Uma regra que olha várias linhas, como "o total não pode ser negativo".

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### Abrir e confirmar

```csharp
await using var transaction = await db.Database.BeginTransactionAsync();

ana.Balance -= 30;
await db.SaveChangesAsync();

bia.Balance += 30;
await db.SaveChangesAsync();

await transaction.CommitAsync();
```

Se um erro acontece antes do `CommitAsync`, tudo é desfeito. Você não precisa de um `catch`: o `await using` cuida disso. Os comandos com `ExecuteSqlAsync` no mesmo `db` também participam.

### Quando você tem novas tentativas ligadas

Com o `EnableRetryOnFailure`, o código acima deu erro:

```text
The configured execution strategy 'NpgsqlRetryingExecutionStrategy'
does not support user-initiated transactions.
```

Faz sentido: para repetir, o EF Core precisa ter o trabalho **inteiro**, e não só o último comando. Entregue-o inteiro:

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

Esse bloco pode rodar mais de uma vez. Então deixe e-mails e chamadas a outros sistemas **fora** dele.

### Não deixe o banco esperando

Abri uma transação, mudei a Ana, e esperei 3 segundos. Outra requisição tentou mudar a Ana, e esperou **3.003 ms**.

Quem muda uma linha a segura até o fim. Então: faça as coisas lentas (chamar outro serviço, esperar a pessoa) **antes** de abrir a transação.

### A regra que uma transação não garante

Regra: as duas contas juntas não podem ficar negativas. Duas pessoas sacam 150 ao mesmo tempo, cada uma de uma conta. As duas olham: "há 200, eu posso".

| Nível | Resultado |
|---|---|
| `ReadCommitted` (padrão) | -50 e -50: **quebrou a regra** |
| `RepeatableRead` | -50 e -50: **quebrou a regra** |
| `Serializable` | Uma passou, a outra recebeu um erro |

```csharp
await using var transaction =
    await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
```

O `Serializable` garante o resultado como se elas tivessem rodado uma depois da outra. O preço: uma delas recebe o erro `40001`, e você precisa **repetir tudo**, lendo de novo. A estratégia acima faz isso. Para conhecer melhor cada nível, veja [níveis de isolamento](/system-design/system-design-concepts/transactions-acid-and-isolation-levels).

### Um erro no meio

Salvei a Carla. Depois tentei outra Ana, que já existe, e deu erro. A transação **continuou viva**: salvei a Duda, confirmei, e a Carla e a Duda estavam lá.

Isso funciona porque o EF Core põe um *savepoint* antes de cada `SaveChangesAsync`, como o ponto de salvamento de um jogo. Mas o objeto com erro continua na lista: use `db.ChangeTracker.Clear()` antes de seguir.

### `TransactionScope`: cuidado

É um jeito mais antigo, que cobre tudo o que está dentro de um bloco. Com `await`, a forma comum não funciona:

```csharp
using var scope = new TransactionScope();
```

Eu a rodei sem confirmar no fim, então nada deveria ter sido salvo. O resultado mudou a cada vez: uma vez ela **salvou**, outra vez deu erro, e outra vez estragou uma consulta posterior, que não tinha nada a ver.

Se você realmente precisa dela, use esta:

```csharp
using var scope = new TransactionScope(
    TransactionScopeOption.Required,
    new TransactionOptions { IsolationLevel = System.Transactions.IsolationLevel.ReadCommitted },
    TransactionScopeAsyncFlowOption.Enabled);

await db.SaveChangesAsync();

scope.Complete();
```

Sem as opções, o nível é `Serializable`, o que quase ninguém espera.

## Trade-offs

- **Um `SaveChangesAsync` é melhor do que uma transação**, quando resolve.
- **Um nível maior não é "melhor".** Ele dá mais erros para repetir. Use só onde há uma regra a proteger.
- **Uma transação não cobre o lado de fora.** Um e-mail enviado não volta. Para isso, veja a [outbox](transactional-outbox-inbox-and-idempotent-consumers).
- **Para um contador simples, você não precisa de nada disso**: veja [concorrência otimista](transactions-and-optimistic-concurrency).

## Documentation Links

- [Transactions, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/transactions) (doc)
- [Connection resiliency, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/miscellaneous/connection-resiliency) (doc)
- [TransactionScope class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.transactions.transactionscope?view=net-10.0) (doc)
- [Transactions in Microsoft.Data.Sqlite, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/data/sqlite/transactions) (doc)
- [Transaction locking and row versioning guide, SQL Server, Microsoft Learn](https://learn.microsoft.com/en-us/sql/relational-databases/sql-server-transaction-locking-and-row-versioning-guide?view=sql-server-ver17) (doc)
- [Transaction Isolation, PostgreSQL documentation](https://www.postgresql.org/docs/current/transaction-iso.html) (doc)
