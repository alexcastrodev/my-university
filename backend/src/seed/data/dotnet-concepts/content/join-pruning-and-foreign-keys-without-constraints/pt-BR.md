---
version: 1.1
updatedAt: 2026-12-25
title: "Poda de joins e chaves estrangeiras sem constraint no EF Core 11"
summary: "A mesma consulta, nos mesmos dados, trouxe 1 pedido no EF Core 10 e 2 no EF Core 11. A causa era um pedido sem cliente. Por que isso acontece, e como procurar essas linhas antes de atualizar."
---
## Objective

Uma tabela com 2 pedidos. O segundo é do cliente 99, que não existe. O banco não tinha uma chave estrangeira para impedir. Rodei o mesmo código em duas versões:

| Consulta | EF Core 10 | EF Core 11 |
|---|---|---|
| Contar os pedidos | 2 | 2 |
| Pedidos com `Include(o => o.Customer)` | 1 | 1 |
| Juntar com clientes, mas devolver só o pedido | **1** | **2** |

A terceira resposta mudou com a atualização, e sem erro. E nas duas versões a contagem diz 2, enquanto o `Include` mostra 1.

Um pedido sem o seu cliente se chama **órfão**. É como uma etiqueta de mala com o nome de um passageiro que não está na lista. Esta lição explica a diferença, e o que fazer.

## Use Cases

- Ir do EF Core 10 para o 11 com um banco antigo.
- Usar uma tabela que vem de uma importação ou de outro sistema.
- Entender por que o total não bate com a lista.

## Deep Dive

Rodei no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### O que mudou na versão 11

Esta consulta junta duas tabelas, mas usa uma só:

```csharp
var orders = db.Orders
    .Join(db.Customers, o => o.CustomerId, c => c.Id, (o, c) => new { o, c })
    .Select(x => x.o);
```

O SQL de cada versão:

```sql
-- EF Core 10
SELECT o."Id", o."CustomerId", o."Total"
FROM "Orders" AS o
INNER JOIN "Customers" AS c ON o."CustomerId" = c."Id"

-- EF Core 11
SELECT o."Id", o."CustomerId", o."Total"
FROM "Orders" AS o
```

O EF Core 11 viu que nada de `Customers` era usado, e tirou a junção. O banco trabalha menos. É uma boa mudança, **se todo pedido tiver um cliente**. Um `INNER JOIN` também joga fora os órfãos, e sem ele os órfãos aparecem.

O EF Core não olha os dados para saber. Ele confia no seu modelo, que diz que o cliente é obrigatório.

### Procure os órfãos antes de atualizar

```csharp
var orphans = await db.Orders
    .Where(o => !db.Customers.Any(c => c.Id == o.CustomerId))
    .Select(o => o.Id)
    .ToListAsync();
```

Faça isso para cada relacionamento que não tem chave estrangeira no banco. Se a lista vier vazia, nada muda para você.

### A melhor correção: deixe o banco cuidar

Corrija os órfãos, e crie a chave estrangeira. Se não dá para corrigir os antigos agora, o PostgreSQL tem um meio-termo:

```sql
ALTER TABLE "Orders" ADD CONSTRAINT "FK_Orders_Customers_CustomerId"
    FOREIGN KEY ("CustomerId") REFERENCES "Customers" ("Id") NOT VALID;
```

O `NOT VALID` aceita os órfãos antigos, e recusa os novos. Testei os dois. Depois da limpeza, rode `VALIDATE CONSTRAINT`.

### Quando órfãos são normais

Em dados importados, o pedido pode chegar antes do cliente. No EF Core 11, diga isso no modelo:

```csharp
modelBuilder.Entity<Order>()
    .HasOne(o => o.Customer)
    .WithMany()
    .HasForeignKey(o => o.CustomerId)
    .IsConstrained(false);
```

Com ele, as respostas mudaram:

| Consulta | Modelo comum | Com `IsConstrained(false)` |
|---|---|---|
| Pedidos com `Include` | 1 | **2**, um com `Customer` nulo |
| Junção, devolvendo só o pedido | 2 | 1 |

Agora o `Include` não esconde nada. Mas o seu código precisa lidar com um `Customer` nulo, embora a classe diga que ele nunca é.

Há outro método de nome parecido, o `ExcludeForeignKeyFromMigrations()`. Ele só evita **criar** a chave na migration. O modelo continua confiando que ela existe, e as respostas foram iguais às do modelo comum. Use só quando outra pessoa cria a chave no banco.

## Trade-offs

- **Uma chave estrangeira faz cada gravação conferir uma coisa a mais.** Em troca, todas as suas consultas concordam entre si.
- **O `IsConstrained` não existe no EF Core 10.** Lá, limpe os órfãos ou faça a junção à mão.
- **Ponha um órfão nos dados de teste** se o banco real tiver algum. É o único jeito de ver a diferença antes da produção.

## Documentation Links

- [What's new in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/whatsnew) (doc)
- [Foreign and principal keys in relationships, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/relationships/foreign-and-principal-keys) (doc)
- [Relationships, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/relationships) (doc)
- [Breaking changes in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/breaking-changes) (doc)
