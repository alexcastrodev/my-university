---
version: 1.1
updatedAt: 2026-12-24
title: "Operações CRUD no EF Core e Seeding"
summary: "Adicionei um cliente, nenhum erro apareceu, e o cliente não estava no banco. As quatro operações básicas do EF Core, e a linha que faz o trabalho de verdade."
---
## Objective

```csharp
db.Customers.Add(new Customer { Name = "Zoe", Email = "zoe@shop.com" });
```

Rodei essa linha e contei os clientes chamados Zoe no banco: **0**. Nenhum erro, nenhum aviso.

O EF Core funciona como uma lista de compras. O `Add` só escreve na lista. Quem vai ao mercado é o `SaveChangesAsync`. Depois de chamá-lo, a contagem deu 1.

Esta lição mostra as quatro operações que todo sistema faz: criar, ler, atualizar e apagar.

## Use Cases

- Fazer as primeiras telas de um sistema com banco.
- Mudar muitas linhas sem carregá-las.
- Pôr os dados iniciais de que o sistema precisa para funcionar.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### O modelo

```csharp
public class Customer
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
}

public class ShopDb(DbContextOptions<ShopDb> options) : DbContext(options)
{
    public DbSet<Customer> Customers => Set<Customer>();
}
```

```csharp
builder.Services.AddDbContext<ShopDb>(options => options.UseNpgsql(connectionString));
```

Cada classe é uma tabela, e cada propriedade é uma coluna. O `ShopDb` é a porta para o banco.

### Criar

```csharp
var customer = new Customer { Name = "Zoe", Email = "zoe@shop.com" };
db.Customers.Add(customer);
await db.SaveChangesAsync();

Console.WriteLine(customer.Id);
```

Depois de salvar, o `Id` que o banco escolheu já está no objeto.

Você pode pôr várias coisas na lista e chamar o `SaveChangesAsync` uma vez só. Elas vão juntas: **ou tudo é salvo, ou nada é**.

### Ler

```csharp
var one = await db.Customers.FindAsync(id);

var list = await db.Customers
    .Where(c => c.Name.StartsWith("A"))
    .OrderBy(c => c.Name)
    .Select(c => new { c.Id, c.Name })
    .Take(20)
    .ToListAsync();
```

- `FindAsync` busca pela chave, e devolve `null` se não existe.
- A consulta só vai ao banco no `ToListAsync`. Antes dele, você só está montando o pedido.
- O `Select` traz só o que você vai mostrar. O `Take` te protege de uma tabela que cresceu.

### Atualizar

```csharp
var customer = await db.Customers.FindAsync(id);
if (customer is null) return Results.NotFound();

customer.Name = "Zoe Silva";
await db.SaveChangesAsync();
```

Não há um comando `Update` aqui. O EF Core [percebe o que mudou](dbcontext-lifetime-and-change-tracking), e manda só aquela coluna.

### Apagar

```csharp
db.Customers.Remove(customer);
await db.SaveChangesAsync();
```

Olhe antes o que vai junto: apagar um cliente pode [apagar os pedidos](relationships-keys-and-delete-behavior).

### Muitas linhas de uma vez

Para dobrar o preço de 10.000 linhas:

| Jeito | Tempo |
|---|---|
| Carregar todas, mudar e salvar | 372 ms |
| `ExecuteUpdateAsync` | **83 ms** |

```csharp
await db.Lines.ExecuteUpdateAsync(set =>
    set.SetProperty(line => line.Price, line => line.Price * 2));

await db.Lines.Where(line => line.Price == 0).ExecuteDeleteAsync();
```

Ele faz a mudança dentro do banco, sem trazer nada. Mas cuidado: **vai na hora**, sem `SaveChangesAsync`. E um `Where` esquecido muda a tabela inteira.

### O banco é o último guarda

Tentei um pedido para um cliente que não existe, e um e-mail que já estava cadastrado:

```text
23503: insert or update on table "Orders" violates foreign key constraint
23505: duplicate key value violates unique constraint "IX_Customers_Email"
```

Eles chegam como `DbUpdateException`. Conferir antes com um `Any` é bom para dar uma mensagem bonita. Mas duas pessoas podem se cadastrar no mesmo instante. Só o banco garante.

### Dados iniciais

```csharp
options.UseNpgsql(connectionString)
    .UseSeeding((context, _) =>
    {
        if (context.Set<Category>().Any()) return;
        context.Set<Category>().Add(new Category { Name = "Books" });
        context.SaveChanges();
    })
    .UseAsyncSeeding(async (context, _, ct) =>
    {
        if (await context.Set<Category>().AnyAsync(ct)) return;
        context.Set<Category>().Add(new Category { Name = "Books" });
        await context.SaveChangesAsync(ct);
    });
```

A pergunta no começo ("já tem algo?") é necessária, porque isso roda a **cada** migration. Escreva as duas versões: a ferramenta de linha de comando usa a que não tem `Async`.

## Trade-offs

- **Um `SaveChangesAsync` para cada linha em um laço é lento.** Ponha tudo na lista, e salve no fim.
- **Não entregue a classe da tabela direto na API.** Use outra classe, com só o que pode sair: veja [DTOs](dtos-and-the-api-contract).
- **O `ExecuteUpdateAsync` não avisa os objetos já carregados.** Eles ficam com o valor antigo.

## Lab

Neste lab você recebe um serviço de jogos e um helper de seed cujos métodos ainda lançam `NotImplementedException`. O seu trabalho é implementar o CRUD com EF Core sobre SQLite, projetar direto para DTOs e semear as linhas de referência de que uma chave estrangeira depende. A ideia central é sentir a diferença entre o que o change tracker sabe e o que realmente chegou ao banco, e quando vale carregar uma entidade ou emitir uma única instrução SQL.

**O cenário**

`Game` tem um `GenreId` obrigatório, então nenhum jogo pode ser guardado até a tabela `Genres` ter linhas. Os testes rodam contra um SQLite em memória e usam **um contexto novo para cada verificação**, de modo que um teste que passa prova que o dado chegou ao banco, e não apenas ao change tracker.

- `Models.cs`: as entidades `Game` e `Genre` e os DTOs `CreateGameDto`, `GameDetailsDto` e `GameSummaryDto`.
- `GameStoreContext.cs`: o `DbContext` com `Games` e `Genres`.
- `GameStoreDb.cs`: o seed dos cinco gêneros (`Fighting`, `Roleplaying`, `Sports`, `Racing`, `Kids and Family`) e o `ConfigureSeeding`.
- `GameService.cs`: o serviço com `CreateAsync`, `GetByIdAsync`, `ListAsync`, `UpdatePriceAsync`, `DeleteAsync` e um `SetPriceAsync` opcional.

**O que você vai fazer, passo a passo**

1. **Semear os gêneros de forma idempotente (TODO-00 e TODO-01).** Em `SeedGenres`, não faça nada se a tabela `Genres` já tem linhas (o seed roda a cada migrate); senão adicione um `Genre` por entrada de `GenreNames` e salve. Em `SeedGenresAsync`, faça o mesmo com os métodos assíncronos do EF Core.
2. **Plugar o seed nas opções (TODO-02).** Em `ConfigureSeeding`, ligue os dois métodos com `UseSeeding` (para `Migrate`/`EnsureCreated`) e `UseAsyncSeeding` (para as versões assíncronas).
3. **Criar (TODO-03).** Em `CreateAsync`, monte um `Game` a partir do DTO, adicione ao contexto, salve e devolva o id gerado pelo banco. Um jogo com gênero inexistente deve falhar com `DbUpdateException`.
4. **Ler um registro (TODO-04).** Em `GetByIdAsync`, busque pela chave primária; devolva `null` se não existir, senão um `GameDetailsDto` (nunca a própria entidade).
5. **Listar com projeção (TODO-05).** Em `ListAsync`, projete todos os jogos, ordenados por `Id`, direto em `GameSummaryDto` com o NOME do gênero, sem carregar entidades que você não vai modificar. O teste confere que o change tracker ficou vazio.
6. **Atualizar e apagar (TODO-06 e TODO-07).** Em `UpdatePriceAsync`, carregue o jogo, mude só o preço e salve, devolvendo `false` se ele não existir. Em `DeleteAsync`, apague com uma única instrução e sem carregar o jogo, sem falhar se o id não existir.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar por que o seed precisa ser idempotente, por que `ListAsync` não deixa nada rastreado e por que `DeleteAsync` não precisa de um `SELECT` antes do `DELETE`.

**Desafios opcionais**

- **TODO-08:** implemente `SetPriceAsync` com `ExecuteUpdateAsync`: um único `UPDATE`, sem tracking.
- **TODO-09:** ligue `LogTo(Console.WriteLine)` nas opções do teste e leia o SQL que `ListAsync` e `DeleteAsync` geram. Há um join? Há um `SELECT` antes do `DELETE`?

**Pré-requisitos:** C# e LINQ, `async`/`await`, conceitos básicos de EF Core (`DbContext`, `DbSet`) e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. No estado inicial os métodos lançam `NotImplementedException` e os testes falham, com cada TODO marcado em comentário em `GameStoreDb.cs` e `GameService.cs`.

## Documentation Links

- [Getting started with EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/get-started/overview/first-app) (doc)
- [Saving data in EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/) (doc)
- [ExecuteUpdate and ExecuteDelete, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete) (doc)
- [Data seeding, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/data-seeding) (doc)
- [Tracking vs no-tracking queries, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/tracking) (doc)
