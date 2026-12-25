---
version: 1.3
updatedAt: 2026-12-25
title: "O que há de novo no EF Core 10"
summary: "Dois filtros com nome, um LEFT JOIN escrito como se pensa, e mudanças em massa com um if. As novidades do EF Core 10 que mudam o seu dia, cada uma com o código e um link para a lição completa."
---
## Objective

O EF Core 10 saiu em novembro de 2025, e tem suporte até **novembro de 2028**. É a versão de suporte longo, e por isso muitas empresas ficam nela.

A lista oficial tem dezenas de itens. É como o manual de um celular novo: você vai usar cinco coisas todo dia, e o resto quase nunca. Aqui estão essas cinco, e onde aprender cada uma.

## Use Cases

- Chegar do EF Core 8 ou 9.
- Descobrir se algo que você fazia à mão já vem pronto.
- Escolher a próxima lição para ler.

## Deep Dive

Rodei os exemplos no .NET 10.0.16, com PostgreSQL 18.

### Filtros com nome

Antes, cada tabela tinha um filtro só. Agora cada um tem um nome, e você desliga apenas o que quer:

```csharp
modelBuilder.Entity<Post>()
    .HasQueryFilter("off", p => !p.Off)
    .HasQueryFilter("gone", p => !p.Gone);

var all = await db.Posts.IgnoreQueryFilters(["gone"]).CountAsync();
```

No meu teste, eram 205.714 linhas com os dois filtros, 240.000 sem o segundo, e 300.000 sem nenhum. Isso evita um perigo antigo: desligar o filtro dos apagados e, junto, o que [separa os clientes](multi-tenancy-discriminator-vs-database-per-tenant).

Lição completa: [filtros globais e com nome](global-and-named-query-filters).

### `LeftJoin`

"Todos os blogs, mesmo os que não têm post". Antes, eram três comandos que ninguém sabia de cor. Agora:

```csharp
var list = await db.Blogs
    .LeftJoin(db.Posts, b => b.Id, p => p.BlogId,
        (b, p) => new { b.Name, Title = p == null ? null : p.Title })
    .ToListAsync();
```

### Mudanças em massa com `if`

O `ExecuteUpdateAsync` muda muitas linhas com um comando só. Agora ele aceita C# comum dentro:

```csharp
await db.Blogs.Where(b => b.Id < 4).ExecuteUpdateAsync(s =>
{
    s.SetProperty(b => b.Old, true);
    if (rename) s.SetProperty(b => b.Name, b => b.Name + "!");
});
```

Lembre que ele não passa pelo `SaveChanges`. A [auditoria por interceptor](ef-core-interceptors-events-and-auditing) não o vê.

### Objetos dentro de uma coluna

Os tipos complexos agora podem ser guardados como JSON, e ser nulos. Para um endereço ou algumas preferências, você não precisa mais de outra tabela. Lição completa: [JSON e tipos complexos](json-columns-and-complex-types).

### Migrations, uma de cada vez

Cada migration agora tem a sua própria transação. Se a terceira falha, as duas primeiras ficam no banco. Saiba disso antes de [aplicá-las em produção](applying-migrations-in-production).

### Para quem usa SQL Server e Cosmos DB

Há os tipos `json` e `vector` do SQL Server 2025, e busca de texto no Cosmos DB. Não os rodei. Os detalhes estão nas lições sobre [vetores](ef-core-vector-search-with-sql-server-2025) e sobre [Cosmos DB](ef-core-nosql-cosmos-db-and-mongodb).

## Trade-offs

- **Precisa do .NET 10.** Não roda em uma versão mais antiga.
- **Atualizar não obriga a usar as novidades.** Troque a versão primeiro, teste, e só depois melhore o código.
- **A versão 11 já existe**, com suporte mais curto. Veja [o que ela traz](whats-new-in-ef-core-11) e [como escolher](dotnet-support-lifecycle-and-choosing-a-target).

## Documentation Links

- [What's new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
- [Breaking changes in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/breaking-changes) (doc)
- [Vector search, SQL Server provider, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/vector-search) (doc)
- [Full-text search, Cosmos DB provider, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/cosmos/full-text-search) (doc)
- [Complex types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/complex-types) (doc)
- [Global query filters, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/filters) (doc)
