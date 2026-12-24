---
version: 1.1
updatedAt: 2026-12-24
title: "Single-Table Design no DynamoDB: Por Que Existe e Quando Não Usá-lo"
summary: Por que usuários e pedidos podem ficar na mesma tabela do DynamoDB, e quando separar.
---
## Objective

No DynamoDB, usuários e pedidos podem ficar na mesma tabela. Parece errado para quem vem do SQL, mas tem um motivo: uma busca só traz o usuário com os pedidos dele. Esta lição mostra quando isso vale a pena, e quando tabelas separadas são melhores.

## Use Cases

- Entender uma tabela com campos chamados `PK` e `SK`.
- Decidir entre uma tabela e várias.
- Carregar uma tela com um pedido em vez de dois.

## Deep Dive

### O motivo

O DynamoDB não tem `JOIN`. Com tabelas separadas, você busca o usuário, espera, e busca os pedidos. Duas viagens na rede, uma depois da outra.

Se os dois têm a mesma partition key, eles ficam juntos, e vêm em uma viagem:

```mermaid
flowchart LR
    A["Aplicação"] -->|"uma busca: PK = USER#1"| P
    subgraph P["Partição USER#1"]
        U["PROFILE"]
        O1["ORDER#2026-12-20"]
        O2["ORDER#2026-12-24"]
    end
```

```javascript
const { Items } = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :user",
  ExpressionAttributeValues: { ":user": "USER#1" }
}))

const user = Items.find(i => i.Type === "User")
const orders = Items.filter(i => i.Type === "Order")
```

No meu teste, trouxe o usuário e 100 pedidos, 101 itens, por 12 unidades.

### Por que os nomes `PK` e `SK`

A mesma coluna guarda `USER#1` e `ORDER#77`, então não pode se chamar `userId`. O prefixo (`USER#`) impede que o usuário 1 seja confundido com o pedido 1. E um campo `Type` diz o que cada item é.

### O ganho é só este

Uma tabela serve para coisas **lidas juntas**. Se as suas telas nunca pedem o usuário e os pedidos ao mesmo tempo, ficar junto não traz nada.

Não é mais barato por si só: você paga pelo que lê, e não por tabela.

### Quando separar

| Uma tabela | Várias tabelas |
|---|---|
| A mesma tela precisa dos dois | Cada tela usa um |
| Os acessos são bem conhecidos | O projeto está começando, e muda toda semana |
| Cada milissegundo importa | O time está aprendendo |
| | Cada coisa tem dono, backup ou TTL diferente |

A própria AWS diz que os dois jeitos são válidos. Um meio-termo comum: uma tabela por serviço, com o que é lido junto, e nunca uma tabela para a empresa inteira.

### Os custos de juntar

- **Ler a tabela a olho é difícil.** Veja `dynamodb-modeling-to-implementation-practical-rules`.
- **Relatórios** precisam separar os tipos ao exportar.
- **Permissões, backup e alarmes** são da tabela inteira.
- **Os Streams** entregam as mudanças de todos os tipos: filtre pelo prefixo da chave na Lambda.

### O pior dos dois

Várias tabelas, com a aplicação fazendo o "join" à mão: busca 20 pedidos, e depois 20 clientes, um por vez. Se é disso que você precisa, use `BatchGet` (até 100 itens por pedido), copie o nome do cliente para o pedido, ou use SQL.

## Trade-offs

- **Dá para começar separado e juntar depois,** mas exige reescrever os dados.
- **Um índice por tipo** é mais fácil de entender que um carregado com tudo. São 20 por tabela, por padrão.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 8, "The What, Why, and When of Single-Table Design in DynamoDB", p. 150-169](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, Best Practices for Designing and Using Partition Keys Effectively](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html) - doc
- [AWS Documentation, Single-Table vs. Multi-Table Design in DynamoDB](https://docs.aws.amazon.com/prescriptive-guidance/latest/dynamodb-data-modeling/single-table-vs-multi-table.html) - doc
- [AWS Documentation, Best Practices for Managing Many-to-Many Relationships (adjacency list / item collections)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-adjacency-graphs.html) - doc
- [AWS Documentation, Querying Tables and Indexes (the Query API operation)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.html) - doc
- [AWS Documentation, Exporting DynamoDB Table Data to Amazon S3](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/S3DataExport.HowItWorks.html) - doc
- [AWS Documentation, PartiQL for DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ql-reference.html) - doc
