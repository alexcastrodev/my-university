---
version: 1.3
updatedAt: 2026-12-25
title: "EF Core com NoSQL: Cosmos DB e MongoDB"
summary: "Um documento antigo sem o campo Total derrubou a lista inteira de pedidos. Como usar o EF Core com o MongoDB, o que funciona hoje, o que muda em relação a um banco comum, e quando o Cosmos DB faz sentido."
---
## Objective

Um banco comum guarda um pedido em pedaços: o pedido em uma tabela, os itens em outra. Um banco de **documentos** guarda tudo junto, como uma pasta com todos os papéis do pedido dentro:

```json
{
  "_id": { "$oid": "6b2db61a595edacadd45a43d" },
  "Number": 1,
  "Address": { "City": "Lisboa" },
  "Lines": [{ "Product": "coffee", "Quantity": 2 }]
}
```

O EF Core sabe trabalhar com dois deles: o **MongoDB** e o **Azure Cosmos DB**. O código parece o de sempre. O jeito de pensar muda. Esta lição mostra onde.

## Use Cases

- Um time que já conhece o EF Core e vai usar o MongoDB.
- Dados que são sempre lidos todos juntos, como um pedido ou um formulário.
- Decidir entre um banco comum e um de documentos.

## Deep Dive

Rodei a parte do MongoDB no .NET 10.0.16, com a versão 10.1.0 do pacote, e no .NET 11.0.1, com a 11.0.0. O servidor era o MongoDB 8. Não rodei o Cosmos DB. Essa parte vem da documentação.

### Configurando

O pacote é o `MongoDB.EntityFrameworkCore`, e é feito pela MongoDB. Use a versão com o mesmo primeiro número do seu EF Core.

```csharp
public class ShopDb(DbContextOptions<ShopDb> options) : DbContext(options)
{
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<Customer> Customers => Set<Customer>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Order>(order =>
        {
            order.ToCollection("orders");
            order.OwnsOne(o => o.Address);
            order.OwnsMany(o => o.Lines);
            order.HasIndex(o => o.Number).IsUnique();
            order.Property(o => o.Version).IsRowVersion();
        });
    }
}
```

```csharp
builder.Services.AddDbContext<ShopDb>(options =>
    options.UseMongoDB("mongodb://localhost:27017", "shop"));
```

`OwnsOne` e `OwnsMany` põem o endereço e os itens **dentro** do pedido. Não existem migrations. O `EnsureCreatedAsync()` criou as coleções e os índices.

### O que funciona

| Usei | Resultado |
|---|---|
| Buscar por um campo de dentro: `o.Address.City == "Lisboa"` | Funcionou |
| Buscar na lista: `o.Lines.Any(l => l.Product == "coffee")` | Funcionou |
| `GroupBy`, `Sum`, `Join` e `Include` | Funcionou |
| `ExecuteDeleteAsync` | Funcionou |
| `ToQueryString()` | Não existe aqui |

Muitos textos antigos dizem que metade dessa lista falha. Nas versões que usei, não falha mais.

Um índice importa aqui tanto quanto em qualquer banco. Com 200 mil pedidos, a busca por cidade levou 38 ms sem índice e 1,6 ms com ele.

### O perigo: documentos antigos

Não há uma tabela que obrigue todos a ter os mesmos campos. Adicionei o campo `Total` à classe, e um pedido antigo não o tinha. **A lista inteira falhou**, por causa de um só documento:

```text
Document element is missing for required non-nullable property 'Total'.
```

Um campo novo precisa aceitar nulo, ou os documentos antigos precisam ser corrigidos antes:

```csharp
public decimal? Discount { get; set; }
```

O contrário correu bem. Um documento tinha um campo que a classe não conhecia. Li, mudei o total e salvei. O campo desconhecido **continuou lá**.

### Salvando mais de um

Salvar um pedido com 50 itens é um documento só, e está sempre inteiro. Essa é a grande vantagem.

Salvar dois pedidos juntos precisa de uma transação, e o MongoDB só tem transações com um *replica set*, ou seja, um grupo de servidores. Em um servidor sozinho:

```text
Standalone servers do not support transactions.
```

Na sua máquina, inicie o MongoDB como um grupo de um só: `mongod --replSet rs0`, e rode `rs.initiate()` uma vez.

E duas pessoas mudando o mesmo pedido? Sem `IsRowVersion()`, a última apagou a mudança da outra, sem erro. Com ele, `DbUpdateConcurrencyException`.

### O que fica junto, e o que fica separado

- **Junto:** o que nasce e morre com o pedido, e tem um limite. Os itens, o endereço de entrega.
- **Separado:** o que vive sozinho ou cresce sem fim. O cliente, os comentários de um produto famoso.

Cada documento tem um limite de 16 MB. Veja [como modelar no MongoDB](/databases/database-concepts/mongodb-schema-design-patterns).

### E o Cosmos DB?

É o banco de documentos do Azure. A escolha mais importante é a **chave de partição**, o campo que diz em qual "gaveta" o documento fica:

```csharp
order.HasPartitionKey(o => o.CustomerId);
```

Você paga por operação. Uma busca com a chave abre uma gaveta, e é barata. Sem ela, abre todas. A chave não pode ser trocada depois, então pense nela antes de tudo.

Nele não existe `Include`, e tudo precisa ser `async`.

## Trade-offs

- **Relatórios que cruzam muitas coisas** são mais fáceis em um banco comum.
- **As regras ficam no seu código.** Nenhuma chave estrangeira impede um pedido de apontar para um cliente que não existe.
- **Na dúvida, use PostgreSQL.** Ele também guarda [JSON dentro de uma coluna](json-columns-and-complex-types), com todo o resto que você já conhece.

## Documentation Links

- [Azure Cosmos DB provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/cosmos/) (doc)
- [Modeling with the Azure Cosmos DB provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/cosmos/modeling) (doc)
- [Querying with the Azure Cosmos DB provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/cosmos/querying) (doc)
- [Saving data with the Azure Cosmos DB provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/cosmos/saving) (doc)
- [What's new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
- [Database providers, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/) (doc)
- [Partitioning and horizontal scaling in Azure Cosmos DB, Microsoft Learn](https://learn.microsoft.com/en-us/azure/cosmos-db/partitioning-overview) (doc)
- [MongoDB Entity Framework Core Provider documentation](https://www.mongodb.com/docs/entity-framework/current/) (doc)
- [Feature limitations, MongoDB EF Core Provider](https://www.mongodb.com/docs/entity-framework/current/limitations/) (doc)
- [Embedded relationships and manual references, MongoDB EF Core Provider](https://www.mongodb.com/docs/entity-framework/current/model-data/relationships/) (doc)
- [Batch changes with transactions, MongoDB EF Core Provider](https://www.mongodb.com/docs/entity-framework/current/interact-data/transactions/) (doc)
