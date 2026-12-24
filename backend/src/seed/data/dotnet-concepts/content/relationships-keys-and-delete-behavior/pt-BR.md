---
version: 1.2
updatedAt: 2026-12-24
title: "Relacionamentos, Chaves e Comportamento de Delete"
summary: "Apaguei um cliente, e 105 linhas sumiram do banco. Um ponto de interrogação no código decide se isso acontece. Como ligar tabelas no EF Core, e o que vai junto quando você apaga."
---
## Objective

```csharp
db.Remove(customer);
await db.SaveChangesAsync();
```

Um cliente. Contei as linhas antes e depois:

| Tabela | Antes | Depois |
|---|---|---|
| Pedidos | 1.000 | 995 |
| Itens dos pedidos | 10.000 | 9.950 |
| Pagamentos | 10.000 | 9.950 |

105 linhas foram junto, sem nenhuma pergunta. É como tirar uma caixa de baixo da pilha: o que estava em cima cai.

Isso não foi um erro: foi o que o meu código pediu, sem eu perceber. Esta lição mostra onde essa decisão é tomada.

## Use Cases

- Ligar pedidos a clientes, e produtos a categorias.
- Decidir o que acontece ao apagar algo que outros usam.
- Entender o erro "violates foreign key constraint".

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### Um cliente, muitos pedidos

```csharp
public class Customer
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public List<Order> Orders { get; set; } = [];
}

public class Order
{
    public int Id { get; set; }

    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;

    public int? SellerId { get; set; }
    public Seller? Seller { get; set; }
}
```

- `CustomerId` é a coluna no banco;
- `Customer` e `Orders` são os atalhos para navegar em C#.

Você não precisa configurar nada: o EF Core reconhece pelos nomes, e também cria um índice.

### O ponto de interrogação que decide

| No código | Significado | Ao apagar o pai |
|---|---|---|
| `int CustomerId` | Todo pedido **tem** um cliente | Os pedidos são **apagados junto** |
| `int? SellerId` | Um pedido **pode não ter** vendedor | O pedido fica, sem vendedor |

O primeiro é o padrão do EF Core para tudo o que é obrigatório.

### O opcional que deu erro

Tentei apagar um vendedor com dois pedidos:

```text
23503: update or delete on table "Sellers" violates foreign key constraint "FK_Orders_Sellers_SellerId"
```

Aí carreguei o vendedor **com** os pedidos (`Include`), e funcionou:

```sql
UPDATE "Orders" SET "SellerId" = NULL WHERE "Id" = 1;
UPDATE "Orders" SET "SellerId" = NULL WHERE "Id" = 2;
DELETE FROM "Sellers" WHERE "Id" = 1;
```

Por padrão, quem esvazia a coluna é o EF Core, e só nos pedidos que ele conhece. Para deixar o banco fazer, diga:

```csharp
modelBuilder.Entity<Order>()
    .HasOne(o => o.Seller)
    .WithMany(s => s.Orders)
    .OnDelete(DeleteBehavior.SetNull);
```

### Escolher o que acontece

| Opção | O que faz | Use para |
|---|---|---|
| `Cascade` | Apaga os filhos junto | O que não existe sem o pai: os itens de um pedido |
| `SetNull` | Esvazia a ligação | O que continua existindo: o pedido de um vendedor que saiu |
| `Restrict` | **Proíbe** apagar o pai | O que não pode sumir: cliente com pedidos |

O meu conselho: para dados importantes, como pedidos e pagamentos, use `Restrict`:

```csharp
modelBuilder.Entity<Order>()
    .HasOne(o => o.Customer)
    .WithMany(c => c.Orders)
    .OnDelete(DeleteBehavior.Restrict);
```

Um erro na hora de apagar é muito melhor do que uma perda que alguém descobre daqui a um mês.

### Tirar um filho da lista o apaga

```csharp
order.Lines.RemoveAt(0);
await db.SaveChangesAsync();
```

O item foi **apagado** do banco. Como um item precisa de um pedido, não há onde ele ficar sem um.

### Muitos dos dois lados

Um produto tem várias etiquetas, e uma etiqueta tem vários produtos:

```csharp
public class Product
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public List<Tag> Tags { get; set; } = [];
}

public class Tag
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public List<Product> Products { get; set; } = [];
}
```

O EF Core cria a tabela do meio sozinho. Se você precisa guardar algo na ligação, como a data, crie uma classe para ela, e ligue os dois lados a ela.

### Que chave usar?

Um número que o banco gera (`int` ou `long`) resolve a maioria dos casos. Não use algo da vida real, como o e-mail, como chave: as pessoas trocam de e-mail. Para ele, use um índice único: `HasIndex(c => c.Email).IsUnique()`.

## Trade-offs

- **O `Cascade` é prático e silencioso.** Antes de apagar, conte o que vai junto.
- **Em um sistema de verdade, apagar é raro.** Muitas vezes o certo é marcar como inativo: veja [filtros de consulta](global-and-named-query-filters).
- **Atalhos dos dois lados são opcionais.** Se você nunca usa `customer.Orders`, não o crie.
- **No .NET 11, é possível ter a ligação sem o banco conferir.** Isso tem surpresas: veja [ligações sem constraint](join-pruning-and-foreign-keys-without-constraints).

## Lab

Neste lab você configura relacionamentos do EF Core em SQLite e observa como a chave estrangeira, o comportamento de exclusão, chaves compostas e alternativas, chaves em shadow e uma entidade de junção muito-para-muitos mudam o que acontece quando linhas desaparecem. Você recebe os modelos e dois contextos com os pontos de configuração vazios (`TODO`), e dois métodos de `ShopService` que lançam `NotImplementedException`. A ideia central é que o comportamento de exclusão decide quem tem a última palavra, o banco ou o EF Core, e que isso só aparece quando os filhos não estão carregados em memória.

**O cenário**

Dois modelos pequenos dividem o lab, e os testes rodam em SQLite em memória com um contexto novo para cada verificação.

- `ShopContext.cs`: categorias, fornecedores, produtos, avaliações (`Review`) e tags. `Review` não tem propriedade de chave estrangeira de propósito, então o EF cria uma coluna `ProductId` em shadow. `ProductTag` é a entidade de junção.
- `LegacyContext.cs`: pedidos que apontam para o cliente pelo e-mail e linhas de pedido com chave de duas colunas.
- `ShopService.cs`: `GetReviewProductIdAsync` e `DetachReviewAsync` para implementar. `DeleteSupplierAsync` já vem pronto.

Como cada checagem usa um contexto novo, os filhos nunca são carregados a menos que o teste os carregue. É isso que expõe a diferença entre `ClientSetNull` e `SetNull`.

**O que você vai fazer, passo a passo**

1. **Anular no banco (TODO-00).** Em `ShopContext`, configure `Product` para `Supplier` com `DeleteBehavior.SetNull`, de modo que o BANCO anule `SupplierId` ao apagar o fornecedor, mesmo sem produtos carregados.
2. **Proibir apagar (TODO-01).** Como `CategoryId` é obrigatória, o padrão é cascade. Configure `Product` para `Category` de forma que apagar uma categoria que ainda tem produtos falhe.
3. **Entidade de junção (TODO-02).** Mantenha as skip navigations de `Product.Tags`, mas use `UsingEntity<ProductTag>` e dê a `AddedOn` o default de banco `CURRENT_TIMESTAMP` com `HasDefaultValueSql`.
4. **Chave composta e alternativa (TODO-03 e TODO-04).** Em `LegacyContext`, declare a chave primária `(OrderId, LineNo)` de `OrderLine` e aponte `Order.CustomerEmail` para `Customer.Email` com `HasForeignKey` e `HasPrincipalKey`.
5. **Ler a chave em shadow (TODO-05).** Em `GetReviewProductIdAsync`, leia a coluna de chave estrangeira de uma `Review` com `EF.Property<int>`.
6. **Apagar órfão (TODO-06).** Em `DetachReviewAsync`, carregue o produto com as avaliações, remova a avaliação de `product.Reviews` e salve, sem chamar `Remove` na avaliação: o EF deve apagá-la porque ela não existe sem produto.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar por que `SetNull` funciona sem carregar os produtos, por que a categoria com produtos lança `DbUpdateException` e por que mudar o e-mail de um cliente (chave alternativa) lança `InvalidOperationException`.

**Desafios opcionais**

- **TODO-07:** imprima `Database.GenerateCreateScript()` do `ShopContext` e ache a cláusula `ON DELETE` de cada chave estrangeira. Qual delas não tem nenhuma?

**Pré-requisitos:** C# e LINQ, `async`/`await`, EF Core básico (`DbContext`, `DbSet`, `SaveChanges`) e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Os pontos a preencher são comentários `TODO-NN` em `ShopContext.cs`, `LegacyContext.cs` e `ShopService.cs`, e cada teste vermelho mostra o que ainda falta.

## Documentation Links

- [Introduction to relationships, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/relationships) (doc)
- [Foreign and principal keys in relationships, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/relationships/foreign-and-principal-keys) (doc)
- [Cascade delete, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/cascade-delete) (doc)
- [Many-to-many relationships, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/relationships/many-to-many) (doc)
- [Keys, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/keys) (doc)
- [Shadow and indexer properties, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/shadow-properties) (doc)
- [Changing foreign keys and navigations, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/change-tracking/relationship-changes) (doc)
