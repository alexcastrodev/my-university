---
version: 1.1
updatedAt: 2026-12-24
title: "Transações e Concorrência Otimista no EF Core"
summary: "Vendi 50 canetas ao mesmo tempo, e o estoque só baixou 4. Quando duas pessoas mudam a mesma coisa, uma mudança some. Como perceber isso, e como evitar."
---
## Objective

O estoque tinha 100 canetas. Fiz 50 vendas ao mesmo tempo, cada uma lendo o estoque, tirando 1 e salvando. Deveriam sobrar 50. Repeti três vezes:

| Tentativa | Estoque no fim |
|---|---|
| 1 | 96 |
| 2 | 99 |
| 3 | 98 |

Quase todas as vendas sumiram, sem nenhum erro.

Imagine duas pessoas com uma cópia do mesmo documento. As duas mudam, e as duas salvam. A segunda a salvar apaga o trabalho da primeira, sem saber. Isso se chama **atualização perdida**.

## Use Cases

- Estoque, saldo, vagas em uma turma.
- Dois funcionários editando o mesmo cadastro.
- Entender uma `DbUpdateConcurrencyException`.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### O `SaveChangesAsync` já é "tudo ou nada"

Se você muda três coisas e salva uma vez, ou as três entram, ou nenhuma entra. Você não precisa fazer nada.

Mas isso **não** te protege de outra pessoa mudando a mesma linha. É outro problema.

### Para um número: deixe o banco fazer a conta

```csharp
var sold = await db.Products
    .Where(p => p.Id == id && p.Stock > 0)
    .ExecuteUpdateAsync(set => set.SetProperty(p => p.Stock, p => p.Stock - 1));

if (sold == 0) return Results.Conflict("Sold out");
```

| 50 vendas juntas | Estoque | Tempo |
|---|---|---|
| Ler, subtrair e salvar | 94 a 99 (errado) | |
| `ExecuteUpdateAsync` | **50** | 34 ms |

O banco faz uma de cada vez. E a condição `Stock > 0` impede vender o que não existe: com 10 canetas e 50 compradores, ele vendeu exatamente 10.

Para contadores e estoque, esta é a melhor solução.

### Para um formulário: um número de versão

Quando uma pessoa edita um nome ou um preço, não há conta a fazer. Aí a solução é descobrir que alguém mudou antes.

Ponha uma versão na linha:

```csharp
public class Product
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public int Stock { get; set; }

    [Timestamp]
    public uint Version { get; set; }
}
```

No PostgreSQL, um `uint` assim usa um número que o banco já guarda em cada linha. No SQL Server, use `byte[]`.

Ao salvar, o EF Core diz: "mude, **se a versão ainda for a que eu li**". Se não for, ele lança `DbUpdateConcurrencyException`:

```csharp
try
{
    await db.SaveChangesAsync();
    return Results.Ok();
}
catch (DbUpdateConcurrencyException)
{
    return Results.Conflict("Someone changed this product. Reload and try again.");
}
```

Isso é concorrência **otimista**: ninguém fica travado, e o conflito é descoberto no fim.

### A armadilha: a versão que vem do formulário

A pessoa abre o formulário, pensa por 5 minutos, e salva. Você precisa comparar com a versão de **5 minutos atrás**. Então o formulário a guarda, e a manda de volta.

A minha primeira tentativa foi esta:

```csharp
product.Version = form.Version;
```

Não protegeu nada: salvou por cima da mudança da outra pessoa, sem erro. O EF Core compara com o valor **original**, o que ele leu agora. O certo é:

```csharp
var product = await db.Products.SingleAsync(p => p.Id == form.Id);
product.Name = form.Name;

db.Entry(product).Property(p => p.Version).OriginalValue = form.Version;

await db.SaveChangesAsync();
```

Com essa linha, o conflito apareceu.

### Repetir sozinho

Você pode pegar o erro, ler de novo e tentar mais uma vez. Funciona, mas veja o custo nas 50 vendas:

| | Tentativas | Tempo |
|---|---|---|
| Versão, repetindo até dar certo | 475 | 156 ms |
| `ExecuteUpdateAsync` | 50 | 34 ms |

E para um formulário, **não repita sozinho**: você estaria apagando a mudança da outra pessoa, que era o que queria evitar. Mostre, e deixe a pessoa decidir.

## Trade-offs

- **A versão é ótima quando os conflitos são raros.** Para uma linha que todo mundo muda, use a conta no banco.
- **O `ExecuteUpdateAsync` não confere a versão por conta própria.** A condição é com você, no `Where`.
- **No .NET 11, um deadlock também chega como `DbUpdateConcurrencyException`.** Olhe a `InnerException` antes de dizer que "alguém mudou".
- **Quando você precisa de vários `SaveChangesAsync` juntos**, veja [transações](explicit-transactions-savepoints-and-transactionscope).

## Documentation Links

- [Transactions, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/transactions) (doc)
- [Handling concurrency conflicts, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/concurrency) (doc)
- [Connection resiliency, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/miscellaneous/connection-resiliency) (doc)
- [Concurrency tokens, Npgsql EF Core provider](https://www.npgsql.org/efcore/modeling/concurrency.html) (doc)
