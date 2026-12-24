---
version: 1.1
updatedAt: 2026-12-24
title: "Estratégias Adicionais do DynamoDB: Unicidade, IDs Sequenciais, e Paginação"
summary: Um e-mail único, números em sequência e páginas no DynamoDB, sem perder dados.
---
## Objective

Três coisas que o SQL dá prontas, e que no DynamoDB você faz: um e-mail único, um número em sequência e páginas. No meu teste, um contador feito do jeito mais óbvio recebeu 100 incrementos e terminou em **1**. Esta lição mostra o jeito certo de cada uma.

## Use Cases

- Impedir duas contas com o mesmo e-mail.
- Numerar pedidos: 1, 2, 3.
- Fazer uma lista com "carregar mais".

## Deep Dive

Rodei tudo no *DynamoDB Local*.

### Um e-mail único

O DynamoDB só garante que não há repetição na chave. Um índice **não garante**: ele aceita valores repetidos. Para o usuário e o e-mail, use dois itens, em uma transação:

```javascript
await db.send(new TransactWriteCommand({
  TransactItems: [
    { Put: {
        TableName: "app",
        Item: { PK: "U#ana", SK: "U", email: "ana@example.com" },
        ConditionExpression: "attribute_not_exists(PK)"
    } },
    { Put: {
        TableName: "app",
        Item: { PK: "EMAIL#ana@example.com", SK: "E" },
        ConditionExpression: "attribute_not_exists(PK)"
    } }
  ]
}))
```

Tentei criar "bia" com o mesmo e-mail: `TransactionCanceledException`, com o motivo `[None, ConditionalCheckFailed]`. O segundo item falhou, e por isso o primeiro também não foi criado.

Para trocar o e-mail, três operações na mesma transação: apagar o marcador antigo, criar o novo, atualizar o usuário. Converta o e-mail para minúsculas antes.

### Números em sequência

Ler, somar 1 e gravar perde incrementos. Com 100 ao mesmo tempo:

| | Valor final |
|---|---|
| Ler, somar e gravar | **1** |
| `ADD`, em uma só operação | **100** |

```javascript
const { Attributes } = await db.send(new UpdateCommand({
  TableName: "app",
  Key: { PK: "REPO#1", SK: "COUNTER" },
  UpdateExpression: "ADD issues :one",
  ExpressionAttributeValues: { ":one": 1 },
  ReturnValues: "UPDATED_NEW"
}))
```

`Attributes.issues` é o número novo, só seu. Depois crie o item com ele.

Dois cuidados. Se o segundo passo falha, falta um número: não use para notas fiscais, que não podem pular. E todos os incrementos vão para um só item, até 1.000 por segundo.

Você precisa mesmo de uma sequência? Um UUID v7 ordena pela criação, e não precisa de contador.

### Não vender mais do que existe

A mesma ideia, com uma condição:

```javascript
await db.send(new UpdateCommand({
  TableName: "app",
  Key: { PK: "PRODUCT#1", SK: "STOCK" },
  UpdateExpression: "ADD quantity :minus",
  ConditionExpression: "quantity > :zero",
  ExpressionAttributeValues: { ":minus": -1, ":zero": 0 }
}))
```

Cinquenta compras ao mesmo tempo, para 10 unidades: 10 deram certo, 40 foram recusadas, e o estoque terminou em 0.

### Páginas

```javascript
const page = async cursor => {
  const r = await db.send(new QueryCommand({
    TableName: "app",
    KeyConditionExpression: "PK = :user",
    ExpressionAttributeValues: { ":user": "USER#1" },
    Limit: 20,
    ExclusiveStartKey: cursor
  }))
  return { items: r.Items, next: r.LastEvaluatedKey }
}
```

- Passe o `next` para o pedido seguinte. Quando ele não vem, acabou.
- **Não confie em uma página vazia.** Com 20 itens em páginas de 10, vieram 10, 10 e **0**. E, com um filtro, uma página vazia pode vir no meio.
- Não existe "ir para a página 7", nem o total: seria preciso ler tudo.
- Não mande o `next` direto para o navegador: ele contém as suas chaves, e o usuário poderia mudá-lo. Assine, ou confira se a `PK` é dele.

Mesmo sem `Limit`, cada resposta tem no máximo 1 MB: quem esquece o `LastEvaluatedKey` perde dados em silêncio.

## Trade-offs

- **Uma transação custa o dobro** em unidades, e aceita até 100 itens.
- **Muitos valores únicos e sequências?** É sinal de que SQL seria mais simples.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 16, "Additional Strategies", p. 269-278](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, Amazon DynamoDB Transactions: How it Works (TransactWriteItems)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html) - doc
- [AWS What's New, Amazon DynamoDB now supports up to 100 actions per transaction (Sept 2022)](https://aws.amazon.com/about-aws/whats-new/2022/09/amazon-dynamodb-supports-100-actions-per-transaction) - doc
- [AWS Documentation, Paginating Table Query Results in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.Pagination.html) - doc
- [AWS Documentation, Update Expressions (SET, REMOVE, ADD, DELETE)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.UpdateExpressions.html) - doc
- [AWS Code Library, Use Atomic Counter Operations in DynamoDB with an AWS SDK](https://docs.aws.amazon.com/code-library/latest/ug/dynamodb_example_dynamodb_Scenario_AtomicCounterOperations_section.html) - doc
