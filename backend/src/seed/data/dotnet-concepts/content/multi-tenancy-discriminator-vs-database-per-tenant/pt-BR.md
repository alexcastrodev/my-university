---
version: 1.2
updatedAt: 2026-12-24
title: "Multi-tenancy: coluna discriminadora vs banco por tenant"
summary: "O cliente 2 abriu o sistema e viu as faturas do cliente 1. O filtro estava lá, e não houve erro. Como separar os dados de vários clientes, e como testar isso."
---
## Objective

Um sistema, duas empresas usando. Cada uma só pode ver as suas faturas. Escrevi o filtro de quatro jeitos, e abri o sistema primeiro como cliente 1, e depois como cliente 2:

| De onde o filtro tira o cliente | Cliente 1 viu | Cliente 2 viu |
|---|---|---|
| De uma propriedade do `DbContext` | a1, a2 | b1, b2 |
| De um campo `static` | a1, a2 | **a1, a2** |
| De um `AsyncLocal` | a1, a2 | **a1, a2** |
| De uma variável dentro do `OnModelCreating` | a1, a2 | **a1, a2** |

Três dos quatro mostraram os dados de outra empresa. Nenhum erro, nenhum aviso. Com um cliente só, todos parecem funcionar.

É como um prédio em que cada apartamento tem a sua chave. Esta lição mostra como fazer as chaves, e como conferir que uma não abre a porta da outra.

## Use Cases

- Um sistema vendido para várias empresas.
- Decidir entre um banco para todos ou um para cada cliente.
- Revisar a separação antes que um problema aconteça.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### Um banco para todos

Cada tabela tem uma coluna que diz de quem é a linha:

```csharp
public class ShopDb(DbContextOptions<ShopDb> options, ITenantProvider tenant)
    : DbContext(options)
{
    public int TenantId => tenant.TenantId;

    public DbSet<Invoice> Invoices => Set<Invoice>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Invoice>().HasQueryFilter(i => i.TenantId == TenantId);
        modelBuilder.Entity<Invoice>().HasIndex(i => new { i.TenantId, i.Number }).IsUnique();
    }
}
```

Por que os outros jeitos falharam? O EF Core monta a consulta **uma vez**, e a guarda. Um `static` ou uma variável comum fica gravado como um número fixo: o do primeiro cliente. Só o que vem do **próprio `DbContext`** é perguntado de novo a cada uso.

Para conferir, olhe o SQL com `ToQueryString()`. Precisa haver um parâmetro, e não um número.

Repare no índice: o número da fatura é único **para cada cliente**. Sem o `TenantId` nele, uma empresa não poderia usar um número que a outra já tem.

### O filtro não protege a gravação

O cliente 1 mandou uma mudança para a fatura `Id = 3`, que é do cliente 2:

```csharp
db.Update(new Invoice { Id = 3, TenantId = 1, Name = "stolen" });
await db.SaveChangesAsync();
```

Funcionou. A fatura **mudou de dono**. Então nunca use `Update` com o que veio da tela. Busque antes, porque a busca tem o filtro:

```csharp
var invoice = await db.Invoices.SingleOrDefaultAsync(i => i.Id == id);
if (invoice is null) return Results.NotFound();
```

### Uma segunda tranca, no banco

As pessoas erram. O PostgreSQL pode aplicar a mesma regra por conta própria, abaixo do seu código. Chama-se *row-level security*:

```sql
CREATE ROLE app_user LOGIN PASSWORD '...';
GRANT SELECT, INSERT, UPDATE, DELETE ON "Invoices" TO app_user;

ALTER TABLE "Invoices" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant ON "Invoices"
    USING ("TenantId" = nullif(current_setting('app.tenant', true), '')::int);
```

A cada conexão, o programa diz quem é o cliente:

```csharp
public class TenantConnection(ITenantProvider tenant) : DbConnectionInterceptor
{
    public override async Task ConnectionOpenedAsync(
        DbConnection connection, ConnectionEndEventData data, CancellationToken ct = default)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT set_config('app.tenant', @tenant, false)";

        var parameter = command.CreateParameter();
        parameter.ParameterName = "tenant";
        parameter.Value = tenant.TenantId.ToString();
        command.Parameters.Add(parameter);

        await command.ExecuteNonQueryAsync(ct);
    }
}
```

Agora, mesmo esquecendo tudo, está protegido:

| | Consulta comum | Com `IgnoreQueryFilters` | SQL à mão |
|---|---|---|---|
| Sem a segunda tranca | 2 | **4** | **4** |
| Com ela | 2 | 2 | 2 |

O roubo da fatura também falhou. E esquecer de dizer quem é o cliente traz **0 linhas**, que é o lado seguro.

Atenção: isso não vale para o administrador. Conectei como `postgres`, e ele viu as 4. O programa precisa de um usuário próprio, que não seja o dono das tabelas.

### Ou um banco para cada um

| | Um banco para todos | Um banco para cada cliente |
|---|---|---|
| Separação | Depende do seu código | Física |
| Custo | Baixo | Cresce com os clientes |
| Mudar as tabelas | Uma vez | Uma vez **para cada** cliente |
| Restaurar um cliente só | Difícil | Fácil |

Há também o meio-termo: um banco, e um *schema* para cada cliente. A documentação do EF Core não recomenda, e as migrations não funcionam bem com isso.

Comece com um banco para todos, com a segunda tranca. Separe só os clientes que exigem, por contrato ou por tamanho.

### O teste que você precisa ter

Crie dois clientes no teste, **no mesmo processo**, e abra o segundo depois do primeiro. Confira que cada um vê só o seu. Esse teste pega os três erros da primeira tabela.

## Trade-offs

- **A segunda tranca deixa o código um pouco mais complexo**, e vale a pena para qualquer dado que importa.
- **Relatórios que juntam todo mundo** precisam de outro usuário no banco. Não desligue o filtro no comum.
- **Com várias regras na mesma tabela**, use [filtros com nome](global-and-named-query-filters).

## Documentation Links

- [Multi-tenancy, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/miscellaneous/multitenancy) (doc)
- [Global query filters, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/filters) (doc)
- [DbContext lifetime, configuration, and initialization, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/dbcontext-configuration/) (doc)
- [Alternating between multiple models with the same DbContext type, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/dynamic-model) (doc)
- [ASP.NET Core Blazor with Entity Framework Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/blazor-ef-core?view=aspnetcore-10.0) (doc)
- [Row Security Policies, PostgreSQL documentation](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) (doc)
