---
version: 1.1
updatedAt: 2026-12-24
title: "GraphQL com Hot Chocolate"
summary: "Um pedido à API virou 101 consultas no banco. Com uma classe pequena, virou 2. O que é GraphQL, como fazer um servidor com o Hot Chocolate, e como protegê-lo de perguntas exageradas."
---
## Objective

Em uma API comum, quem decide o que vem na resposta é o servidor. É um prato feito. O **GraphQL** é um self-service: quem pede escolhe os campos.

```graphql
{
  authors {
    name
    books { title }
  }
}
```

Muito cômodo para quem pede. Para o servidor, há uma armadilha. Com 100 autores, esta pergunta causou:

| Como foi feito | Consultas no banco |
|---|---|
| O jeito mais óbvio | **101** |
| Com um *DataLoader* | **2** |

No jeito óbvio, ele busca os autores, e depois vai ao banco uma vez para **cada** autor, para buscar os livros.

## Use Cases

- Telas diferentes (celular, web, parceiro) que precisam de campos diferentes dos mesmos dados.
- Uma tela que junta dados de muitos lugares.
- Decidir se o GraphQL vale a pena para você.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com o Hot Chocolate 16.8. Use a versão do EF Core com o mesmo número do seu .NET: misturando a 10 e a 11, a minha aplicação não iniciou (`MissingMethodException`).

### O servidor

```bash
dotnet add package HotChocolate.AspNetCore
dotnet add package HotChocolate.Types.Analyzers
```

```csharp
[QueryType]
public static partial class Query
{
    public static async Task<List<Author>> GetAuthorsAsync(ShopDb db, CancellationToken ct) =>
        await db.Authors.OrderBy(a => a.Name).Take(100).ToListAsync(ct);
}
```

```csharp
[assembly: Module("ShopTypes")]
```

```csharp
builder.Services.AddGraphQLServer().AddShopTypes();

var app = builder.Build();
app.MapGraphQL();
```

O `GetAuthorsAsync` vira o campo `authors`. A linha do `Module` dá o nome ao método `AddShopTypes`, que registra todas as suas classes. Em desenvolvimento, abra `/graphql` no navegador: há uma tela para testar as perguntas.

### O DataLoader

```csharp
[ObjectType<Author>]
public static partial class AuthorType
{
    public static async Task<Book[]> GetBooksAsync(
        [Parent] Author author, IBooksByAuthorDataLoader books, CancellationToken ct) =>
        await books.LoadAsync(author.Id, ct) ?? [];
}

internal static class Loaders
{
    [DataLoader]
    public static async Task<ILookup<int, Book>> GetBooksByAuthorAsync(
        IReadOnlyList<int> authorIds, ShopDb db, CancellationToken ct) =>
        (await db.Books.Where(b => authorIds.Contains(b.AuthorId)).ToListAsync(ct))
        .ToLookup(b => b.AuthorId);
}
```

Imagine um garçom. Sem ele, o garçom vai à cozinha para cada cliente. Com ele, anota todos os pedidos da mesa e vai **uma vez**. O pacote cria o `IBooksByAuthorDataLoader` a partir do nome do seu método.

Faça um para cada relação entre tabelas.

### Erros vêm com um 200

Fiz um campo lançar uma exceção:

```json
{
  "errors": [ { "message": "Unexpected Execution Error", "path": ["promotion"] } ],
  "data": { "authors": [ { "name": "Ana" } ], "promotion": null }
}
```

O status foi **200**: uma parte funcionou. Se o seu monitoramento só olha o status, nunca vai ver esses erros. Olhe também o campo `errors`. A mensagem original não vazou.

Um campo que não existe dá 400, antes de tocar no banco.

### Perguntas exageradas

Um autor tem livros, que têm um autor, que tem livros... Alguém pode escrever isso 50 vezes. O Hot Chocolate vem com proteções ligadas:

- **ciclos**: a minha pergunta que ia e voltava foi recusada com 400, com **zero** consultas no banco;
- **custo**: cada campo vale pontos, e há um máximo.

Mas o custo só sabe o tamanho de uma lista se você disser. Nunca devolva uma lista sem limite: no exemplo, há um `Take(100)`. Para listas grandes, use o `[UseConnection]`, que entrega em páginas.

### Quem pode ver?

Existe um endereço só, `/graphql`, então proteger por rota não basta. Proteja por campo, com o atributo `[Authorize]` de `HotChocolate.Authorization`, e não o do ASP.NET Core.

E cuidado ao devolver a classe do banco: **todos** os campos dela podem ser pedidos. Se há um `Password` ali, ele vai aparecer.

## Trade-offs

- **Para uma aplicação com uma tela, uma API comum é mais simples.** Em um teste no .NET 10, uma rota feita para a tela respondeu 1.201 bytes com 1 consulta, e o GraphQL, 1.657 bytes com 2.
- **Um cache HTTP comum não ajuda.** Todas as perguntas vão para o mesmo endereço.
- **Você perde o controle das consultas**: quem pede pode inventar uma combinação que você nunca testou. Se só as suas aplicações a usam, aceite só perguntas cadastradas (*persisted operations*).

## Documentation Links

- [DataLoader, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/fetching-data/batching/dataloader) (doc)
- [Projections, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/fetching-data/projections) (doc)
- [Pagination, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/fetching-data/pagination) (doc)
- [Subscriptions, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/defining-a-schema/subscriptions) (doc)
- [Cost analysis, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/security/cost-analysis) (doc)
- [Authorization, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/security/authorization) (doc)
- [Persisted operations, ChilliCream](https://chillicream.com/docs/hotchocolate/v16/performance/trusted-documents) (doc)
- [ChilliCream License 1.0, ChilliCream](https://chillicream.com/licensing/chillicream-license) (doc)
- [Hot Chocolate repository, GitHub](https://github.com/ChilliCream/graphql-platform) (doc)
