---
version: 1.1
updatedAt: 2026-12-24
title: "Relacionamentos Um-para-Muitos no DynamoDB: Cinco Estratégias de Modelagem"
summary: Quatro jeitos de guardar "um cliente tem muitos pedidos" no DynamoDB, e como escolher.
---
## Objective

Um cliente tem muitos pedidos. Uma empresa tem muitos usuários. Em SQL é uma chave estrangeira e um `JOIN`. No DynamoDB há quatro jeitos, e a escolha depende de quantos filhos existem, e de como você os busca. Esta lição compara os quatro.

## Use Cases

- Guardar os endereços de um cliente.
- Listar os usuários de uma empresa.
- Achar as lojas de um país, de uma cidade ou de um bairro.

## Deep Dive

Rodei os exemplos no *DynamoDB Local*.

```mermaid
flowchart TD
    A{"Poucos itens, sempre lidos<br/>com o pai?"} -->|sim| B["Uma lista dentro do item"]
    A -->|não| C{"Você busca os filhos<br/>pelo pai?"}
    C -->|sim| D["Mesma PK, uma SK por filho"]
    C -->|"também por outro campo"| E["Um índice com esse campo"]
```

### 1. Dentro do item

Para poucos filhos, que ninguém busca sozinhos:

```javascript
const customer = {
  PK: "CUSTOMER#ana", SK: "CUSTOMER",
  addresses: { home: { city: "Lisboa" }, work: { city: "Porto" } }
}
```

Uma só leitura traz tudo. Mas o item tem limite de 400 KB, e cada escrita cobra pelo item **inteiro**. Defina um máximo, como 10 endereços.

### 2. Copiar o dado do pai para o filho

O nome do autor, em cada post. Evita mais uma busca. A pergunta é o que acontece quando ele muda:

| O dado | Copiar? |
|---|---|
| Nunca muda: data de nascimento, preço pago | sim |
| Muda raramente, poucas cópias | sim, e atualize todas |
| Muda muito, ou tem milhares de cópias | não |

Atualizei um nome em 300 cópias: 300 escritas e **600 unidades**, porque o item também estava em um índice. E, durante a atualização, os dois nomes existem.

### 3. A mesma partição: o mais comum

| PK | SK |
|---|---|
| `ORG#1` | `#META` |
| `ORG#1` | `USER#ana` |
| `ORG#1` | `USER#bia` |

```javascript
const { Items } = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :org",
  ExpressionAttributeValues: { ":org": "ORG#1" }
}))
```

Voltou a empresa primeiro (`#` vem antes das letras), e depois os usuários em ordem. Para trazer só os usuários, acrescente `begins_with(SK, "USER#")`.

### 4. Um índice

Quando o filho já tem outro lugar, ou você busca de dois jeitos. O chamado está em `TICKET#7`, e precisa aparecer na lista do usuário: dê a ele `GSI1PK = "USER#ana"` e `GSI1SK = "2026-12-24#7"`.

### Vários níveis

País, cidade, código postal. Coloque os níveis na sort key, do maior para o menor:

| PK | SK |
|---|---|
| `STORE#PT` | `Lisboa#1100#0` |
| `STORE#PT` | `Lisboa#1200#1` |
| `STORE#PT` | `Porto#4000#2` |

`begins_with(SK, "Lisboa#")` trouxe as duas de Lisboa. Mas "todas com código postal 1200, em qualquer cidade" não é possível: os níveis só funcionam da esquerda para a direita.

## Trade-offs

- **Contar os filhos não é de graça.** `Select: "COUNT"` lê todos. Se é um número que aparece muito, guarde um contador no pai.
- **Um pai com milhões de filhos** é uma partição quente. Divida por mês: `ORG#1#2026-12`.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 11, "Strategies for one-to-many relationships", p. 182-198](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, Best Practices for Modeling Relational Data in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-relational-modeling.html) - doc
- [AWS Documentation, Query](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.html) - doc
- [AWS Documentation, Best Practices for Using Sort Keys to Organize Data](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-sort-keys.html) - doc
- [AWS Documentation, Service, Account, and Table Quotas in Amazon DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ServiceQuotas.html) - doc
- [AWS Documentation, Managing Complex Workflows with DynamoDB Transactions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html) - doc
