---
version: 1.3
updatedAt: 2026-12-24
title: "EF Core, ADO.NET, Dapper e a Escolha da Abordagem de Acesso a Dados"
summary: "Fiz a mesma consulta com ADO.NET, Dapper e EF Core. A diferença entre o mais rápido e o mais lento foi de 0,1 ms. Como escolher, olhando para o que pesa de verdade."
---
## Objective

"O EF Core é lento, use o Dapper." Resolvi medir. A mesma consulta, trazendo 100 produtos do PostgreSQL:

| Ferramenta | .NET 10 | .NET 11 |
|---|---|---|
| ADO.NET | 1,04 ms | 0,77 ms |
| Dapper | 1,03 ms | 0,76 ms |
| EF Core | 1,14 ms | 1,07 ms |

A diferença ficou entre 0,1 e 0,3 **milésimo** de segundo. Um índice que falta custa centenas de vezes mais.

São três jeitos de fazer a mesma viagem: montar o carro, alugar, ou pegar um táxi. Todos usam a mesma estrada, e a estrada é o que demora.

## Use Cases

- Escolher como um projeto novo vai acessar o banco.
- Decidir se uma consulta lenta deve sair do EF Core.
- Usar dois deles juntos, na mesma transação.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18 e Dapper 2.1. Não compare as duas colunas entre si: foram execuções diferentes.

### A mesma consulta, três vezes

**ADO.NET**: você faz tudo.

```csharp
await using var command = dataSource.CreateCommand(
    "SELECT id, name, price FROM products WHERE category_id = @category");
command.Parameters.AddWithValue("category", categoryId);

var products = new List<ProductRow>();
await using var reader = await command.ExecuteReaderAsync();
while (await reader.ReadAsync())
    products.Add(new ProductRow(reader.GetInt32(0), reader.GetString(1), reader.GetDecimal(2)));
```

**Dapper**: você escreve o SQL, e ele monta os objetos.

```csharp
await using var connection = await dataSource.OpenConnectionAsync();
var products = await connection.QueryAsync<ProductRow>(
    "SELECT id, name, price FROM products WHERE category_id = @categoryId",
    new { categoryId });
```

**EF Core**: você escreve C#, e ele escreve o SQL.

```csharp
var products = await db.Products
    .Where(p => p.CategoryId == categoryId)
    .Select(p => new ProductRow(p.Id, p.Name, p.Price))
    .ToListAsync();
```

Nos três, o valor vai **separado** do texto da consulta. Nunca cole no texto: veja [o que acontece](ado-net-connections-commands-readers-and-pooling).

### O que você ganha?

| | ADO.NET | Dapper | EF Core |
|---|---|---|---|
| Quem escreve o SQL | Você | Você | Ele |
| Monta os objetos | Você | Ele | Ele |
| Sabe o que mudou, e salva só isso | Não | Não | Sim |
| Cria e atualiza as tabelas | Não | Não | Sim, com [migrations](ef-core-migrations-workflow) |
| O compilador avisa se você renomeia uma coluna | Não | Não | Sim |

### Como escolher

1. **Comece com o EF Core.** Ele resolve a maioria das telas de um sistema com menos código.
2. **Uma consulta é difícil de escrever em C#?** Escreva o SQL dentro do próprio EF Core, com o [`SqlQuery`](raw-sql-unmapped-types-and-views).
3. **São muitos relatórios, todos em SQL?** Acrescente o Dapper para eles.
4. **Milhões de linhas entrando de uma vez?** Use o driver diretamente, com o `COPY`: veja [ADO.NET](ado-net-connections-commands-readers-and-pooling).

### Dois juntos, na mesma transação

Você não precisa escolher só um. O EF Core empresta a conexão dele:

```csharp
await using var transaction = await db.Database.BeginTransactionAsync();

db.Products.Add(product);
await db.SaveChangesAsync();

await db.Database.GetDbConnection().ExecuteAsync(
    "UPDATE products SET price = price * 2 WHERE category_id = @categoryId",
    new { categoryId }, transaction.GetDbTransaction());

await transaction.CommitAsync();
```

Testei com um rollback no fim: a inserção do EF Core e a mudança do Dapper foram desfeitas juntas.

Ele precisa de `using Microsoft.EntityFrameworkCore.Storage;` para o `GetDbTransaction`.

### A minha consulta está lenta?

Antes de trocar de ferramenta, olhe o SQL que o EF Core fez:

```csharp
Console.WriteLine(query.ToQueryString());
```

O problema é quase sempre um destes: falta um índice, [uma consulta para cada linha](loading-related-data-and-n-plus-one), ou trazer colunas que ninguém usa. Os três também existem no Dapper.

### E o NoSQL?

O EF Core também conversa com o [Cosmos DB e o MongoDB](ef-core-nosql-cosmos-db-and-mongodb). Mas o jeito de pensar os dados é outro: a ferramenta ser a mesma não quer dizer que o modelo é.

## Trade-offs

- **O EF Core esconde o SQL.** Isso é confortável, até o dia em que ele faz um ruim. Aprenda a ler o que ele gera.
- **Com o Dapper, um erro no SQL só aparece ao rodar.** Tenha um teste para cada consulta.
- **Antes de atualizar o EF Core, confira o pacote do seu banco.** Os que não são da Microsoft podem demorar para ter a versão nova.
- **Para Native AOT, há limites** no EF Core e no Dapper. Veja [Native AOT](native-aot-and-its-limits).

## Lab

Neste lab você passa o mesmo pequeno domínio por três camadas de acesso a dados (ADO.NET puro, Dapper e EF Core) sobre um único banco SQLite em memória, e termina com um repositório de documentos minúsculo. Você recebe o esquema e os dados de teste prontos, e as classes de acesso são stubs que lançam `NotImplementedException`. A ideia central é sentir o que cada ferramenta custa e o que entrega (SQL e mapeamento manual, SQL manual com mapeamento automático, LINQ com change tracking), misturar duas delas numa mesma transação e ver o que se ganha e se perde quando o formato dos dados é flexível. Tudo roda dentro do processo de teste: sem servidor, sem Docker, sem rede.

**O cenário**

O domínio tem categorias e produtos. A coluna de preço se chama `unit_price`, mas a propriedade se chama `UnitPrice`, de propósito.

- `Schema.cs` (pronto): cria `Categories`, `Products` (com `CHECK (unit_price >= 0)`) e `Documents`, e semeia as categorias Books, Games e Empty.
- `AdoNetProducts.cs`, `DapperProducts.cs`, `EfProducts.cs`: os stubs a implementar, um por ferramenta.
- `DocumentStore.cs`: o repositório de chave e documento JSON (opcional).
- `AppDbContext.cs` e `Models.cs` (prontos): o contexto do EF Core e as entidades `Product` e `Category`.

Cada teste abre uma conexão em memória e a mantém aberta, então o banco vive o tempo do teste.

**O que você vai fazer, passo a passo**

1. **ADO.NET na mão (TODO-00).** Em `FindByCategory` e `Add`, use `SqliteCommand` com parâmetros (nunca concatenação) e mapeie o `SqliteDataReader` linha a linha. `Add` usa `INSERT ... RETURNING Id` e respeita `cmd.Transaction`. Uma entrada hostil como `x'); DROP TABLE Products; --` deve ser gravada literalmente.
2. **Transação (TODO-01).** Em `AddAll`, insira tudo numa transação: se uma linha violar o `CHECK`, nada pode ficar gravado.
3. **Dapper (TODO-02).** Em `FindByCategory`, use `Query<T>` com um objeto anônimo de parâmetros e faça `unit_price` mapear para `UnitPrice` (`DefaultTypeMap.MatchNamesWithUnderscores` ou um alias no `SELECT`). O resultado deve ser igual ao do ADO.NET.
4. **Sem N+1 (TODO-03).** Em `CategoriesWithProducts`, traga todas as categorias (inclusive a vazia) com seus produtos numa só query: `LEFT JOIN`, `Query<Category, Product?, Category>` com `splitOn` e um dicionário para reaproveitar a `Category`.
5. **EF Core somente leitura (TODO-04).** Em `ListReadOnly`, escreva a mesma consulta em LINQ sem change tracking. O teste confere que `ChangeTracker.Entries()` fica vazio, enquanto uma consulta normal rastreia.
6. **Misturar na mesma transação (TODO-05).** Em `RaisePrices`, abra uma transação do EF, compartilhe `db.Database.GetDbConnection()` e passe `tx.GetDbTransaction()` ao Dapper para multiplicar os preços. Com `commit` falso tudo deve ser desfeito.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar quando escolheria cada ferramenta e por que o Dapper atualizou 3 linhas mesmo no cenário de rollback sem deixar rastro.

**Desafios opcionais**

- **TODO-06:** `DocumentStore` faz `Put`, `Get` e `FindKeys` por caminho JSON (`json_extract`). Repare que nada impede um documento de apontar para uma categoria inexistente.
- **TODO-07:** `DapperProducts.AddAll` insere uma lista inteira com uma única chamada a `Execute`.

**Pré-requisitos:** C# e LINQ básicos, SQL básico (SELECT, JOIN, INSERT, transações), noções de EF Core e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Cada método começa lançando `NotImplementedException` com um comentário `TODO-NN` dizendo o que fazer, então os testes vermelhos são o seu checklist.

## Documentation Links

- [Entity Framework Core overview, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/) (doc)
- [Database providers, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/) (doc)
- [Compare EF6 and EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/efcore-and-ef6/) (doc)
- [What's new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
- [Microsoft.Data.Sqlite overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/data/sqlite/) (doc)
- [NativeAOT support and precompiled queries (experimental), EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/nativeaot-and-precompiled-queries) (doc)
- [File-based apps, .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/sdk/file-based-apps) (doc)
- [Dapper, GitHub](https://github.com/DapperLib/Dapper) (doc)
