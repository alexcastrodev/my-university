---
version: 1.2
updatedAt: 2026-12-24
title: "Do Modelo à Implementação: As Regras Práticas de DeBrie para Construir a Tabela"
summary: Seis regras para o código que usa o DynamoDB, com o erro silencioso que cada uma evita.
---
## Objective

O desenho das chaves está pronto. Agora vem o código, e é nele que os erros acontecem: o DynamoDB aceita quase tudo sem reclamar. Esta lição dá seis regras que evitam os mais comuns, com o erro que cada uma impede.

## Use Cases

- Escrever a camada de acesso ao DynamoDB.
- Revisar o código de outra pessoa.
- Entender por que um item sumiu de um índice.

## Deep Dive

Rodei os exemplos no *DynamoDB Local*.

### 1. As chaves existem em um só lugar

```javascript
const orderKey = (userId, date, id) => ({ PK: `USER#${userId}`, SK: `ORDER#${date}#${id}` })

const toItem = o => ({
  ...orderKey(o.userId, o.date, o.id),
  ...(o.status === "OPEN" && { GSI1PK: "OPEN", GSI1SK: `${o.date}#${o.id}` }),
  Type: "Order",
  id: o.id, userId: o.userId, date: o.date, total: o.total, status: o.status
})

const toOrder = ({ PK, SK, GSI1PK, GSI1SK, Type, ...order }) => order
```

O resto da aplicação recebe um pedido, e nunca vê `PK`. Se você monta `USER#1` à mão em cinco lugares, um dia alguém escreve `User#1`, e a busca volta vazia, sem erro.

### 2. Guarde os campos além da chave

`userId` e `date` estão na chave **e** nos próprios campos. Não tire o valor de dentro da chave com `split("#")`: no dia em que o formato mudar, isso quebra.

### 3. Cada índice tem os próprios campos

Não use a `SK` como chave de dois índices. No dia em que um muda, o outro quebra junto. Use `GSI1PK` e `GSI1SK` para o primeiro, `GSI2PK` para o segundo.

### 4. Todo item tem um `Type`

Custa poucos bytes, e serve para separar os tipos em um relatório, em uma migração e no console.

### 5. Diga se o item precisa existir

| Operação | Surpresa |
|---|---|
| `Put` em um item que existe | **troca tudo**: os campos que você não mandou somem |
| `Update` em um item que não existe | **cria** um, incompleto |
| `Delete` em um item que não existe | diz que deu certo |

A solução é uma condição:

```javascript
await db.send(new UpdateCommand({
  TableName: "app",
  Key: orderKey("1", "2026-12-24", "77"),
  UpdateExpression: "SET #status = :done REMOVE GSI1PK, GSI1SK",
  ConditionExpression: "attribute_exists(PK)",
  ExpressionAttributeNames: { "#status": "status" },
  ExpressionAttributeValues: { ":done": "DONE" }
}))
```

Sem o `attribute_exists`, atualizar um pedido com o número errado cria um pedido fantasma, só com o `status`.

Repare no `REMOVE`: ele tira o pedido do índice dos abertos. Deixar o campo vazio não serve: `""` e `null` na chave de um índice dão erro.

### 6. Um teste por busca

Rode o *DynamoDB Local* nos testes, e confira também as unidades:

```bash
docker run -p 127.0.0.1:8000:8000 amazon/dynamodb-local
```

Uma busca que passa de 1 para 50 unidades em uma mudança aparece na revisão, e não na conta.

### E os nomes curtos?

O nome de cada campo conta no tamanho de **cada item**. Quarenta campos de 28 letras consumiram 2 unidades de escrita em vez de 1. Só vale a pena em tabelas muito grandes: `status` é melhor que `s` para quem lê.

## Trade-offs

- **`status`, `name`, `date` e outras 500 palavras são reservadas,** e dão erro nas expressões. Use o apelido com `#`, sempre.
- **Bibliotecas** como ElectroDB (JavaScript) ou o *Enhanced Client* (Java) fazem as regras 1 a 4 por você.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 9, "From modeling to implementation", p. 164-173](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, CreateTable API Reference (BillingMode, KeySchema, GlobalSecondaryIndexes)](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_CreateTable.html) - doc
- [AWS Documentation, Read/Write Capacity Mode (Provisioned vs. On-Demand)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadWriteCapacityMode.html) - doc
- [AWS Documentation, Best Practices for Using Secondary Indexes in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-indexes.html) - doc
- [AWS Documentation, DynamoDB Enhanced Client (AWS SDK for Java 2.x)](https://docs.aws.amazon.com/sdk-for-java/latest/developer-guide/dynamodb-enhanced-client.html) - doc
- [AWS Documentation, Exporting DynamoDB Table Data to Amazon S3](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/S3DataExport.HowItWorks.html) - doc
