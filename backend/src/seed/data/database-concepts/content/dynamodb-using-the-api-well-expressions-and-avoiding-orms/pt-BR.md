---
version: 1.2
updatedAt: 2026-12-24
title: "Usando Bem a API do DynamoDB: Expressões e Evitando ORMs"
summary: Como escrever atualizações e condições no DynamoDB, os erros comuns e quando usar uma biblioteca.
---
## Objective

Uma atualização no DynamoDB é um texto pequeno, a *expressão*. Com ela, o banco faz a conta, confere a condição e grava, em um só passo, sem ninguém no meio. Esta lição mostra as quatro partes, os erros que todo mundo encontra no começo, e quando uma biblioteca ajuda.

## Use Cases

- Somar em um contador ou em uma lista sem ler antes.
- Impedir que duas pessoas sobrescrevam uma à outra.
- Entender um `ValidationException`.

## Deep Dive

Rodei tudo no *DynamoDB Local*.

### Uma atualização

```javascript
await db.send(new UpdateCommand({
  TableName: "app",
  Key: { PK: "USER#1", SK: "PROFILE" },
  UpdateExpression: "SET #name = :name, tags = list_append(if_not_exists(tags, :empty), :new) ADD visits :one REMOVE draft",
  ConditionExpression: "attribute_exists(PK)",
  ExpressionAttributeNames: { "#name": "name" },
  ExpressionAttributeValues: { ":name": "Ana", ":empty": [], ":new": ["vip"], ":one": 1 }
}))
```

| Palavra | Faz |
|---|---|
| `SET` | grava um valor, ou calcula com ele |
| `ADD` | soma em um número, ou inclui em um *set* |
| `REMOVE` | apaga um campo |
| `DELETE` | tira itens de um *set* |

`#name` é um apelido para o nome de um campo, e `:name` para um valor. Use um apelido sempre: mais de 500 palavras são reservadas, como `name`, `status` e `date`.

### Erros que obtive

| Fiz | Resultado |
|---|---|
| `SET n = n + :one`, sem o campo `n` | erro |
| `ADD n :one`, sem o campo `n` | funciona: começa em 0 |
| `list_append` em uma lista que não existe | erro: use `if_not_exists` |
| `SET address.home = :c`, sem `address` | erro: crie o mapa antes |
| Um valor declarado e não usado | erro |

### Uma condição

Sem ela, o último a gravar ganha, e ninguém fica sabendo. Com um número de versão:

```javascript
await db.send(new UpdateCommand({
  TableName: "app",
  Key: { PK: "USER#1", SK: "PROFILE" },
  UpdateExpression: "SET email = :email, version = version + :one",
  ConditionExpression: "version = :read",
  ExpressionAttributeValues: { ":email": "new@example.com", ":one": 1, ":read": 1 }
}))
```

Três atualizações ao mesmo tempo, todas com a versão 1: uma deu certo, e duas receberam `ConditionalCheckFailedException`. Quem recebe lê de novo, e decide.

Para saber o que estava lá, peça `ReturnValuesOnConditionCheckFailure: "ALL_OLD"`: o erro vem com o item atual, sem outra leitura.

Uma escrita recusada pela condição também é cobrada.

### Repetir sem fazer duas vezes

O SDK repete sozinho quando a rede falha. Um `SET` repetido não faz mal, mas um `ADD` pode somar duas vezes. Em uma transação, mande um `ClientRequestToken`: mandei o mesmo duas vezes, e ele somou só uma.

### Uso uma biblioteca?

Um ORM tradicional esconde as buscas, e aqui é importante vê-las: um `user.orders` inocente pode virar 20 pedidos. Mas escrever expressões à mão cansa, e dá erros.

O meio-termo é uma biblioteca feita para o DynamoDB, que monta as chaves e as expressões, e deixa você escolher a operação:

| Linguagem | Biblioteca |
|---|---|
| JavaScript | ElectroDB, DynamoDB Toolbox |
| Java | DynamoDB Enhanced Client |
| Python | o próprio `boto3`, com `Key` e `Attr` |

### Em JavaScript

`0.1 + 0.2` é gravado como `0.30000000000000004`: guarde dinheiro em centavos. E um `Date` dá erro: converta com `toISOString()`.

## Trade-offs

- **Um `Update` cobra pelo item inteiro,** mesmo mudando um campo: 3 unidades para um item de 3 KB.
- **Separe o que muda muito** (um contador) do que é grande (um texto), em dois itens.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 5, "Using the DynamoDB API", p. 77-93, and Chapter 6, "Expressions", p. 95-119](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, DynamoDB Expressions Overview](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.html) - doc
- [AWS Documentation, Expression Attribute Names and Values](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.ExpressionAttributeNames.html) - doc
- [AWS Documentation, Update Expressions (SET, REMOVE, ADD, DELETE)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.UpdateExpressions.html) - doc
- [AWS Documentation, Condition Expressions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.ConditionExpressions.html) - doc
- [AWS Documentation, PartiQL for DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ql-reference.html) - doc
- [AWS SDK for JavaScript v3, DynamoDBDocumentClient (lib-dynamodb)](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/Package/-aws-sdk-lib-dynamodb/) - doc
- [ElectroDB, DynamoDB library documentation](https://electrodb.dev/) - doc
- [DynamoDB Toolbox, documentation](https://www.dynamodbtoolbox.com/) - doc
