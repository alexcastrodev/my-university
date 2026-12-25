---
version: 1.3
updatedAt: 2026-12-25
title: "O que há de novo no EF Core 11"
summary: "A mesma consulta foi de 203 ms para 30 ms, sem mudar uma linha de código. As novidades do EF Core 11 que importam, com o SQL de antes e de depois, e o que ainda depende do SQL Server 2025."
---
## Objective

O EF Core 11 saiu em novembro de 2026, junto com o .NET 11. Rodei a mesma consulta nas duas versões, com 300 mil posts:

| | EF Core 10 | EF Core 11 |
|---|---|---|
| Agrupar os posts por blog, com o nome do blog | 203 ms | **30 ms** |

O código é idêntico. Quem mudou foi o tradutor, que agora escreve um SQL melhor. É como trocar o GPS do carro: o destino é o mesmo, mas o caminho não passa mais duas vezes pela mesma rua.

Esta lição mostra o que veio de graça, e o que você pode começar a usar.

## Use Cases

- Decidir se vale a pena ir do 10 para o 11.
- Usar os operadores novos.
- Entender por que o SQL dos logs mudou.

## Deep Dive

Rodei os exemplos no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### De graça: um SQL melhor

A consulta da tabela acima:

```csharp
var top = await db.Posts
    .GroupBy(p => p.BlogId)
    .Select(g => new { g.Key, Top = g.Max(p => p.Blog.Name) })
    .ToListAsync();
```

```sql
-- EF Core 10: mais uma busca dentro, para cada blog
SELECT p."BlogId" AS "Key", (
    SELECT max(b."Name")
    FROM "Posts" AS p0
    INNER JOIN "Blogs" AS b ON p0."BlogId" = b."Id"
    WHERE p."BlogId" = p0."BlogId") AS "Top"
FROM "Posts" AS p
GROUP BY p."BlogId"

-- EF Core 11: uma passada só
SELECT p."BlogId" AS "Key", max(b."Name") AS "Top"
FROM "Posts" AS p
INNER JOIN "Blogs" AS b ON p."BlogId" = b."Id"
GROUP BY p."BlogId"
```

Não espere isso em tudo. Depende da consulta. Em outro teste, com `AsSplitQuery`, não vi uma diferença clara.

O EF Core 11 também tira as junções que ninguém usa. Isso **pode mudar a quantidade de linhas** se houver pedidos sem cliente. Veja [a lição sobre isso](join-pruning-and-foreign-keys-without-constraints).

### Operadores novos

```csharp
// O blog com mais posts
var champion = await db.Blogs.MaxByAsync(b => b.Posts.Count);

// O Exists, das listas do C#, agora vira SQL
var popular = await db.Blogs.Where(b => b.Posts.Exists(p => p.Views > 975)).ToListAsync();

// Todos dos dois lados, com ou sem par
var both = await db.Set<A>()
    .FullJoin(db.Set<B>(), a => a.Id, b => b.Id, (a, b) => new { a, b })
    .ToListAsync();
```

No EF Core 10, o `Exists` dava erro, e os outros dois não existiam.

### Um índice dentro do JSON

```csharp
modelBuilder.Entity<Customer>().ComplexProperty(c => c.Contact, c => c.ToJson());
modelBuilder.Entity<Customer>().HasIndex("Contact.City");
```

Ele cria o índice nesse campo. Na versão 10, era preciso escrever o SQL na migration.

### Dois branches com migrations

Duas pessoas criam uma migration cada, em branches separados. Antes, o Git juntava as duas sem reclamar, e a ordem podia ficar errada. Agora o arquivo guarda o nome da última migration, e o Git mostra um **conflito**. É de propósito: refaça uma delas em cima da outra. Veja [o trabalho com migrations](ef-core-migrations-workflow).

### Para quem usa SQL Server 2025

Há índices de vetores e de texto criados pelo modelo, e a ordem por relevância. Não rodei esses em um servidor. As lições: [vetores](ef-core-vector-search-with-sql-server-2025), [texto](full-text-search-with-ef-core) e [JSON](sql-server-json-contains-and-path-exists-in-ef-core).

## Trade-offs

- **Precisa do .NET 11, com suporte mais curto.** O EF Core 10 vai até novembro de 2028.
- **Há mudanças que o compilador não mostra.** Leia [o guia de atualização](upgrading-from-ef-core-10-to-11-breaking-changes) antes.
- **O pacote do seu banco precisa ter a versão 11.** Os de PostgreSQL, SQLite, SQL Server e MongoDB já têm.

## Documentation Links

- [What's new in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/whatsnew) (doc)
- [Breaking changes in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/breaking-changes) (doc)
- [Vector search, SQL Server provider, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/vector-search) (doc)
- [Complex types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/complex-types) (doc)
- [Migrations overview, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/) (doc)
- [.NET 11 release notes, GitHub](https://github.com/dotnet/core/tree/main/release-notes/11.0) (doc)
