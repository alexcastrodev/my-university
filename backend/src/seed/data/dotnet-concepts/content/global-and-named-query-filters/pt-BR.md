---
version: 1.1
updatedAt: 2026-12-24
title: "Query Filters Globais e Nomeados (EF Core 10)"
summary: "Desliguei o filtro dos apagados, e os dados de outro cliente apareceram junto. Como escrever uma regra uma vez e tê-la em toda consulta, e aonde ela não chega."
---
## Objective

O meu sistema tem duas regras para os blogs: esconder os **apagados**, e mostrar só os do **cliente atual**. Para uma tela de lixeira, precisei ver os apagados:

```csharp
db.Blogs.IgnoreQueryFilters()
```

| | O que veio |
|---|---|
| Normal | vivo |
| Com `IgnoreQueryFilters()` | vivo, apagado, **o de outra pessoa** |

Ele desligou **todos** os filtros. Um cliente viu os dados de outro.

Um filtro de consulta é como óculos coloridos: você põe uma vez, e tudo o que olha tem a cor. É uma grande ajuda. O perigo é esquecer que está com eles, ou tirá-los sem querer.

## Use Cases

- Exclusão lógica: marcar como apagado, sem apagar.
- Um sistema com vários clientes no mesmo banco.
- Desligar uma regra sem desligar a outra.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### Duas regras, com nome

```csharp
public class ShopDb(DbContextOptions<ShopDb> options, ICurrentTenant tenant)
    : DbContext(options)
{
    public const string SoftDelete = "SoftDelete";
    public const string Tenant = "Tenant";

    private readonly string _tenantId = tenant.Id;

    public DbSet<Blog> Blogs => Set<Blog>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Blog>()
            .HasQueryFilter(SoftDelete, blog => !blog.IsDeleted)
            .HasQueryFilter(Tenant, blog => blog.TenantId == _tenantId);
    }
}
```

Desde o EF Core 10, cada filtro pode ter um nome. Daqui em diante, o `db.Blogs` já vem filtrado, em qualquer consulta. E você pode desligar **só um**:

```csharp
db.Blogs.IgnoreQueryFilters([ShopDb.SoftDelete])
```

O resultado: `vivo, apagado`. A regra do cliente continuou ligada.

Use as constantes. Escrevi o nome errado de propósito, e não houve erro: o filtro simplesmente continuou ligado.

### Posts que somem

Há 3 posts na tabela. Veja:

```csharp
await db.Posts.ToListAsync();

await db.Posts.Include(post => post.Blog).ToListAsync();
```

A primeira trouxe 3. A segunda, **1**. Pedir o blog junto fez sumir os posts dos blogs escondidos.

E a primeira também é um problema: mostrou posts de outro cliente, porque o filtro está em `Blog`, e não em `Post`. A solução para as duas é a mesma regra no post:

```csharp
modelBuilder.Entity<Post>()
    .HasQueryFilter(ShopDb.SoftDelete, post => !post.Blog.IsDeleted)
    .HasQueryFilter(ShopDb.Tenant, post => post.Blog.TenantId == _tenantId);
```

### O que o filtro não cobre

| | É filtrado? |
|---|---|
| `db.Blogs`, `FindAsync`, `ExecuteUpdateAsync` | Sim |
| `db.Blogs.FromSql(...)` | Sim |
| `db.Database.SqlQuery<T>(...)` | **Não**: vieram os 3 |
| `db.Database.ExecuteSqlAsync(...)` | **Não** |
| Gravar | **Não**: gravei um blog para outro cliente |

O filtro é para **ler** pelo EF Core. Ao gravar, preencha o cliente você mesmo, em um lugar só, como um [interceptor](ef-core-interceptors-events-and-auditing).

### Um item apagado ainda ocupa o nome

Apaguei um blog (marquei) e tentei criar outro com o mesmo nome:

```text
23505: duplicate key value violates unique constraint
```

Para o banco, ele ainda está lá. Faça o índice olhar só os vivos:

```csharp
modelBuilder.Entity<Blog>()
    .HasIndex(blog => blog.Name)
    .IsUnique()
    .HasFilter("\"IsDeleted\" = false");
```

### Antes do EF Core 10

Havia só um filtro para cada classe, sem nome. Chamar `HasQueryFilter` duas vezes não somava: **o segundo apagava o primeiro**. Se você atualiza um projeto antigo, procure por isso.

## Trade-offs

- **É uma ajuda, não uma tranca.** Qualquer pessoa da equipe pode desligá-lo. Para separar clientes com segurança, ponha uma regra também no banco: veja [multi-tenancy](multi-tenancy-discriminator-vs-database-per-tenant).
- **Apagar de verdade às vezes é obrigatório.** Leis de privacidade podem exigir apagar os dados. Marcar não é apagar.
- **Pense no índice.** Essas colunas entram em **toda** consulta.
- **Teste com dois clientes e um item apagado.** Com só um de cada, o erro não aparece.

## Lab

Neste lab você declara soft delete e multi-tenancy uma única vez no modelo, desliga uma regra de cada vez com filtros nomeados e aplica uma mesma regra a toda entidade que tem o flag. Você recebe `AppDbContext` com duas entidades com `IsDeleted` e um id de tenant em `Blog`, mas sem nenhum filtro, então toda consulta devolve todas as linhas de todos os tenants. O seu trabalho é adicionar os filtros e depois as consultas que contornam deliberadamente um deles. A ideia central é que nomear os filtros (EF Core 10) permite ignorar só um, em vez do `IgnoreQueryFilters()` que derruba tudo, inclusive a isolação entre tenants.

**O cenário**

Um blog pertence a um tenant e pode ser apagado logicamente, e um post também pode ser apagado logicamente.

- `Entities.cs`: a interface `ISoftDelete`, `Blog` (com `TenantId` e `IsDeleted`) e `Post` (com `IsDeleted`).
- `AppDbContext.cs`: o contexto, que recebe o `tenantId`, e as constantes `SoftDeletionFilter` e `TenantFilter`. Compartilhar os nomes entre o modelo e as consultas evita erros de digitação, que `IgnoreQueryFilters` aceita em silêncio.
- `BlogQueries.cs`: `Visible` (pronto), `IncludingDeleted`, `AcrossTenants` e `Undelete`, para ajustar.

Os testes usam SQLite em memória e semeiam blogs de dois tenants (`t1` e `t2`), cada um com um blog apagado.

**O que você vai fazer, passo a passo**

1. **Filtro de tenant (TODO-00).** Em `OnModelCreating`, adicione em `Blog` um filtro nomeado `TenantFilter`: só linhas com `TenantId` igual a `_tenantId`, usando o overload de `HasQueryFilter` que recebe um nome. A lambda lê o campo, e o EF o transforma em parâmetro por instância do contexto.
2. **Soft delete em tudo (TODO-01).** Percorra os tipos de entidade que implementam `ISoftDelete` e dê a cada um um filtro nomeado `SoftDeletionFilter` para `IsDeleted == false`. A lambda precisa ser montada com `System.Linq.Expressions` e aplicada com `entityType.SetQueryFilter(nome, lambda)`.
3. **Incluir apagados (TODO-02).** Em `IncludingDeleted`, ignore só o filtro de soft delete: o tenant continua valendo.
4. **Atravessar tenants (TODO-03).** Em `AcrossTenants`, ignore só o filtro de tenant: os apagados continuam escondidos.
5. **Desfazer exclusão com segurança (TODO-04).** Em `Undelete`, encontre o blog com só o filtro de soft delete desligado. O filtro de tenant deve continuar ligado, para que o blog de outro tenant fique fora de alcance.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar por que `Undelete` com `IgnoreQueryFilters()` sem nome seria um bug de segurança, por que `Blog` tem dois filtros e `Post` só um, e por que cada instância do contexto enxerga o seu próprio tenant.

**Desafios opcionais**

- **TODO-05:** chame `IgnoreQueryFilters(["Typo"])` e veja o resultado. O EF Core reclama de um nome que não existe?
- **TODO-06:** adicione um `HasQueryFilter` sem nome ao lado dos nomeados e leia a exceção lançada quando o modelo é construído. Não há teste para esses dois desafios.

**Pré-requisitos:** EF Core básico (`DbContext`, `DbSet`, consultas LINQ), lambdas e árvores de expressão (leia o código, você vai montar uma) e o .NET 10 SDK. Os testes usam SQLite em memória, sem Docker.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. O `OnModelCreating` está vazio com comentários `TODO-00` e `TODO-01`, e as consultas `IncludingDeleted`, `AcrossTenants` e `Undelete` ainda não ignoram filtro nenhum, então os testes vermelhos mostram o que falta.

## Documentation Links

- [Global query filters, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/filters) (doc)
- [What's new in EF Core 10, named query filters, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
- [Multi-tenancy in EF Core applications, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/miscellaneous/multitenancy) (doc)
- [EntityTypeBuilder.HasQueryFilter, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.entityframeworkcore.metadata.builders.entitytypebuilder-1.hasqueryfilter) (doc)
- [EntityFrameworkQueryableExtensions.IgnoreQueryFilters, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.entityframeworkcore.entityframeworkqueryableextensions.ignorequeryfilters) (doc)
