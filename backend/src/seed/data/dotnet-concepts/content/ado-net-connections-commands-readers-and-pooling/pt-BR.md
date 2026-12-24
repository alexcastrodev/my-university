---
version: 1.1
updatedAt: 2026-12-24
title: "ADO.NET: conexões, comandos, readers e pooling"
summary: "Cinco conexões que ninguém devolveu fizeram o sexto cliente esperar 2 segundos e receber um erro. Como o .NET fala com o banco por baixo: conexões, comandos e o empréstimo de conexões."
---
## Objective

Abrir uma conexão com o banco é caro. Então o .NET funciona como um aluguel de bicicletas: há algumas prontas, você pega uma, usa e **devolve**.

Pus um limite de 5 e esqueci de devolver. Depois pedi a sexta:

```text
2001 ms -> NpgsqlException: The connection pool has been exhausted
```

Ela esperou 2 segundos na fila e desistiu. Quando devolvi só uma, o próximo pedido levou 0,1 ms.

Esse aluguel se chama *pool*. O EF Core e o Dapper também o usam, então esse erro aparece em qualquer projeto.

## Use Cases

- Entender o erro "the connection pool has been exhausted".
- Escrever SQL na mão sem abrir um buraco de segurança.
- Inserir muitos dados rapidamente.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18. Os números são do .NET 10. As ideias valem para o SQL Server e os outros; só mudam os nomes das classes.

### A base

```csharp
builder.Services.AddSingleton(_ => NpgsqlDataSource.Create(connectionString));
```

```csharp
await using var command = dataSource.CreateCommand(
    "SELECT id, name, price FROM products WHERE category_id = @category");
command.Parameters.AddWithValue("category", categoryId);

var products = new List<ProductRow>();
await using var reader = await command.ExecuteReaderAsync();
while (await reader.ReadAsync())
    products.Add(new ProductRow(reader.GetInt32(0), reader.GetString(1), reader.GetDecimal(2)));
```

- `NpgsqlDataSource` é a loja de aluguel. Uma para o programa inteiro;
- `await using` é o que devolve a conexão, mesmo se houver um erro no meio. **Nunca esqueça**;
- `reader` lê uma linha por vez. Um resultado de um milhão de linhas não precisa caber na memória.

### Quanto o pool economiza?

| 200 vezes: abrir, perguntar, fechar | Cada uma |
|---|---|
| Com pool | 0,09 ms |
| Sem pool | 3,33 ms |

Foi 37 vezes mais rápido. Ele já vem ligado. Então abra tarde e feche cedo: fechar é só devolver.

### Nunca cole texto no SQL

Digitei `' OR 1=1 --` no campo de nome:

| Como a consulta foi montada | Linhas que vieram |
|---|---|
| `$"... WHERE name = '{input}'"` | **3, a tabela inteira** |
| `WHERE name = @name` | 0 |

Na primeira, o que a pessoa digitou virou parte do comando. É como se o cliente escrevesse no seu bloco de pedidos. Com o `@name`, o valor vai separado, e é só um valor.

Isso é a injeção de SQL. Use sempre parâmetros, também no Dapper e no SQL cru do EF Core.

### Inserir muito

10.000 linhas:

| Jeito | Tempo |
|---|---|
| Um `INSERT` por vez | 771 ms |
| `NpgsqlBatch`, de 1.000 em 1.000 | 56 ms |
| `COPY` | **11 ms** |

Um por vez, cada linha faz uma viagem de ida e volta ao banco. Juntas, vão na mesma viagem:

```csharp
await using var batch = new NpgsqlBatch(connection);
foreach (var product in products)
{
    var insert = new NpgsqlBatchCommand("INSERT INTO products (name, price) VALUES (@name, @price)");
    insert.Parameters.AddWithValue("name", product.Name);
    insert.Parameters.AddWithValue("price", product.Price);
    batch.BatchCommands.Add(insert);
}
await batch.ExecuteNonQueryAsync();
```

```csharp
await using var writer = await connection.BeginBinaryImportAsync(
    "COPY products (name, price) FROM STDIN (FORMAT BINARY)");
foreach (var product in products)
{
    await writer.StartRowAsync();
    await writer.WriteAsync(product.Name);
    await writer.WriteAsync(product.Price);
}
await writer.CompleteAsync();
```

Se falta o `CompleteAsync`, nada é salvo. No SQL Server, o equivalente é o `SqlBulkCopy`.

### O pool acabou. E agora?

1. Procure uma conexão, um `reader` ou um `DbContext` sem `await using`. É a causa mais comum.
2. Procure uma transação que fica aberta enquanto o código chama outra API. A bicicleta está parada na porta de alguém.
3. Só então pense em aumentar o limite. Ele é 100 por padrão, e é **para cada cópia da sua aplicação**: 10 cópias podem pedir 1.000, e o banco pode não aceitar.

### Preciso disto no dia a dia?

Para escrever, quase nunca: use o [EF Core ou o Dapper](ef-core-ado-net-dapper-and-nosql). Para entender os erros, sempre.

## Trade-offs

- **Rápido na mão quer dizer mais código**, e nenhuma ajuda do compilador. Deixe para os poucos lugares que precisam.
- **O `COPY` é tudo ou nada**: uma linha inválida cancela tudo. Para dados que vêm de fora, carregue em uma tabela temporária e confira lá.
- **O tempo limite de um comando é de 30 segundos.** Para um relatório, aumente o `CommandTimeout` só nele, e não para tudo.

## Documentation Links

- [SQL Server connection pooling (ADO.NET), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/framework/data/adonet/sql-server-connection-pooling) (doc)
- [DbDataSource class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.data.common.dbdatasource?view=net-10.0) (doc)
- [DbBatch class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.data.common.dbbatch?view=net-10.0) (doc)
- [Npgsql basic usage, Npgsql documentation](https://www.npgsql.org/doc/basic-usage.html) (doc)
- [Npgsql connection string parameters, Npgsql documentation](https://www.npgsql.org/doc/connection-string-parameters.html) (doc)
- [Npgsql performance, Npgsql documentation](https://www.npgsql.org/doc/performance.html) (doc)
