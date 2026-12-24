---
version: 1.1
updatedAt: 2026-12-24
title: "SQL Bruto, Tipos Não Mapeados e Views"
summary: "Digitei um texto estranho na busca, e a consulta devolveu todos os 300.000 pedidos. Como escrever SQL à mão no EF Core sem abrir uma porta para ataques."
---
## Objective

Uma busca pelo nome do cliente, de dois jeitos que parecem quase iguais:

```csharp
db.Orders.FromSqlRaw("SELECT * FROM \"Orders\" WHERE \"Customer\" = '" + name + "'")

db.Orders.FromSql($"""SELECT * FROM "Orders" WHERE "Customer" = {name}""")
```

No campo do nome, digitei `' or 1=1 --`:

| | Pedidos devolvidos |
|---|---|
| A primeira | **300.000** (todos) |
| A segunda | 0 |

Na primeira, o que a pessoa digita vira parte da **ordem** dada ao banco. É como um cheque em branco: quem preenche decide o valor. Isso é *SQL injection*. Na segunda, o texto vai separado, como um **valor**, e nunca vira uma ordem.

O LINQ resolve quase tudo. Esta lição é para o resto: como escrever SQL à mão com segurança.

## Use Cases

- Um relatório difícil de escrever em LINQ.
- Ler uma view do banco.
- Usar algo que só o seu banco tem.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### Três portas

| Você quer | Use |
|---|---|
| Objetos de uma tabela sua | `db.Orders.FromSql($"...")` |
| Outro formato, como um relatório | `db.Database.SqlQuery<T>($"...")` |
| Mudar, sem receber linhas | `db.Database.ExecuteSqlAsync($"...")` |

As três recebem um texto com `$`, e cada `{valor}` vira um parâmetro seguro.

As que terminam em `Raw` não fazem isso. Quando juntei textos com `+` no `FromSqlRaw`, o compilador deu o aviso `EF1003`. Trate-o como erro.

### Um relatório

```csharp
public record CustomerRow(string Customer, int Total);

var rows = await db.Database
    .SqlQuery<CustomerRow>($"""
        SELECT "Customer", count(*)::int AS "Total"
        FROM "Orders"
        GROUP BY "Customer"
        """)
    .Where(row => row.Total > 10)
    .OrderBy(row => row.Customer)
    .Take(20)
    .ToListAsync();
```

O `CustomerRow` não precisa ser uma tabela. E repare: você pode continuar com LINQ depois. O EF Core põe o seu SQL dentro de um maior, então **não termine com ponto e vírgula**.

Os nomes das colunas precisam bater com os da classe. Com uma letra errada, deu erro:

```text
The required column 'Customer' was not present in the results of a 'FromSql' operation.
```

Já uma coluna **sobrando** é ignorada sem aviso.

Para um valor só, chame a coluna de `Value`:

```csharp
var names = await db.Database
    .SqlQuery<string>($"""SELECT "Name" AS "Value" FROM "Blogs" """)
    .ToListAsync();
```

### Os filtros ficam de fora

O `FromSql` obedece aos [filtros globais](global-and-named-query-filters). O `SqlQuery` **não**: trouxe os apagados e os de outro cliente. Em um relatório, escreva essas condições à mão.

### O nome da tabela não pode ser um parâmetro

```csharp
await db.Database.ExecuteSqlAsync($"DELETE FROM {table}");
```

Deu erro de sintaxe: um parâmetro é só para **valores**. Se o nome da tabela ou da coluna muda, escolha em uma lista sua, com um `switch`. Nunca use o que a pessoa digitou.

### Uma view

Uma *view* é uma consulta com nome, guardada no banco. Se você usa o mesmo relatório em vários lugares, vale a pena:

```csharp
public class CustomerTotal
{
    public string Customer { get; set; } = "";
    public int Total { get; set; }
}

modelBuilder.Entity<CustomerTotal>().HasNoKey().ToView("customer_totals");
```

Depois disso, ela é usada como uma tabela: `db.Set<CustomerTotal>().Where(...)`. Crie-a em uma [migration](ef-core-migrations-workflow), com `migrationBuilder.Sql(...)`. Como não tem chave, é só para ler.

## Trade-offs

- **O compilador não confere o seu SQL.** Se alguém renomeia uma coluna, você só descobre ao rodar. Tenha um teste para cada consulta, com o banco de verdade.
- **SQL à mão te prende a um banco.** O `::int` acima só funciona no PostgreSQL.
- **Primeiro tente o LINQ.** Ele é seguro por padrão, e muda junto com as suas classes.

## Documentation Links

- [SQL queries, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/sql-queries) (doc)
- [Keyless entity types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/keyless-entity-types) (doc)
- [What's new in EF Core 8, raw SQL queries for unmapped types, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-8.0/whatsnew#raw-sql-queries-for-unmapped-types) (doc)
- [Entity types, view mapping, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/entity-types#view-mapping) (doc)
- [Managing migrations, arbitrary changes via raw SQL, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/managing#arbitrary-changes-via-raw-sql) (doc)
