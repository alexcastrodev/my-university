---
version: 1.2
updatedAt: 2026-12-24
title: "Tradução de Queries e Performance no EF Core"
summary: "A mesma busca levou 17 ms ou 320 ms, e a diferença foi uma palavra no lugar errado. Como o seu C# vira SQL, e o que deixa uma consulta lenta."
---
## Objective

Estas duas buscas dão os mesmos 60 pedidos, entre 300.000:

```csharp
db.Orders.Where(o => o.Customer == name).ToList();

db.Orders.AsEnumerable().Where(o => o.Customer == name).ToList();
```

| | Tempo | Memória usada |
|---|---|---|
| A primeira | 17 ms | 0,1 MB |
| A segunda | **320 ms** | **224 MB** |

Na primeira, você pede ao bibliotecário: "me traga os livros deste autor". Na segunda, pede **todos** os livros, e procura em casa.

O EF Core traduz o seu C# para SQL. Esta lição mostra onde a tradução termina, e como ajudar o banco.

## Use Cases

- Uma lista que fica lenta quando a tabela cresce.
- Entender o erro "could not be translated".
- Fazer uma tela que mostra os resultados em partes.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18. Os números são do .NET 10.

### O que dá para traduzir

```csharp
await db.Orders.Where(o => o.Customer.StartsWith("A")).ToListAsync();

await db.Orders.Where(o => IsVip(o)).ToListAsync();
```

A primeira funciona. A segunda dá erro, porque `IsVip` é um método seu, e o banco não o conhece:

```text
The LINQ expression '...' could not be translated.
```

Esse erro é bom. A alternativa seria trazer a tabela inteira sem te contar.

As saídas, em ordem:

1. escreva a regra dentro do `Where`, com comparações simples;
2. filtre o que der no banco, e só então use `AsEnumerable()` para o resto.

### Veja o SQL

```csharp
Console.WriteLine(query.ToQueryString());
```

Ele mostra o SQL sem rodar. Faça isso antes e depois de atualizar o EF Core, porque o SQL do mesmo C# pode mudar.

### Peça pouco

- `Select` com só as colunas da tela;
- `Take` sempre, mesmo quando "são poucos";
- `AnyAsync()` para saber se algo existe. Ele levou 1 ms, e o `CountAsync() > 0` levou 18 ms, porque conta todos.

### Páginas: o problema do `Skip`

Para mostrar a página 10.000 com `Skip`, o banco passa por 199.980 pedidos, e os joga fora. É como abrir um livro na página 500 virando uma por uma.

O outro jeito é um **marcador**: guarde o último pedido mostrado, e peça os próximos depois dele.

Mas o jeito de escrever importa muito. Esta é a forma que você encontra na maioria dos exemplos, e que esta lição também ensinava antes:

```csharp
.Where(o => o.CreatedAt < last.CreatedAt
         || (o.CreatedAt == last.CreatedAt && o.Number < last.Number))
```

Medi, com um índice nas duas colunas:

| Página 10.000 | Tempo |
|---|---|
| `Skip` | 16 ms |
| Marcador com "ou" (acima) | 15 ms |
| Marcador com "e" (abaixo) | **1 ms** |

```csharp
var page = await db.Orders
    .Where(o => o.CreatedAt <= last.CreatedAt
             && (o.CreatedAt < last.CreatedAt || o.Number < last.Number))
    .OrderByDescending(o => o.CreatedAt).ThenByDescending(o => o.Number)
    .Take(20)
    .ToListAsync();
```

Os resultados são os mesmos. A diferença é que `CreatedAt <= last.CreatedAt`, sozinho, diz ao banco onde começar no índice. Com o "ou", o PostgreSQL não conseguiu descobrir isso.

Mais duas vantagens do marcador: ele não repete um item quando alguém cria um novo entre as páginas (com o `Skip`, vi isso acontecer). Mas não deixa pular para a página 37. É ideal para o "carregar mais".

### Uma consulta que roda o tempo todo

O EF Core precisa entender o seu C# a cada chamada. Para uma consulta pequena que roda milhares de vezes, você pode deixá-la pronta:

```csharp
public static class Queries
{
    public static readonly Func<ShopDb, int, Task<Order?>> OrderById =
        EF.CompileAsyncQuery((ShopDb db, int id) =>
            db.Orders.AsNoTracking().SingleOrDefault(o => o.Id == id));
}
```

Ela foi de 607 para 399 microssegundos. É um ganho pequeno. Use só se você mediu e faz diferença.

### Mudar muitas linhas

Não carregue 10.000 linhas para mudar uma coluna. O [`ExecuteUpdateAsync`](ef-core-crud-operations-and-seeding) faz isso dentro do banco.

## Trade-offs

- **Primeiro o índice, depois o resto.** Nenhum truque em C# compensa uma busca sem índice.
- **O `AsEnumerable` não é proibido.** Ele é certo depois do filtro, com poucas linhas.
- **Meça com muitos dados.** Com 10 linhas, todos os jeitos são rápidos.

## Documentation Links

- [How queries work, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/how-query-works) (doc)
- [Client vs. server evaluation, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/client-eval) (doc)
- [ExecuteUpdate and ExecuteDelete, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete) (doc)
- [SQL queries, FromSql and FromSqlRaw, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/sql-queries) (doc)
- [Pagination, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/pagination) (doc)
- [What is new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
