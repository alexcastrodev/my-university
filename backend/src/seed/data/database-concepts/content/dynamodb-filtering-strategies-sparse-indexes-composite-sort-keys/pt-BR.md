---
version: 1.1
updatedAt: 2026-12-24
title: "Estratégias de Filtragem no DynamoDB: Índices Esparsos e Sort Keys Compostas"
summary: Por que o filtro do DynamoDB não economiza, e três jeitos de filtrar com a chave.
---
## Objective

O DynamoDB tem um filtro, o `FilterExpression`, mas ele não faz o que parece: lê tudo, cobra por tudo, e só depois joga fora o que não serve. Pedi 2 pedidos e paguei por 101. Esta lição mostra três jeitos de filtrar com a chave, pagando só pelo que volta.

## Use Cases

- Buscar por estado, por categoria ou por período.
- Reduzir o custo de uma busca com filtro.
- Entender por que uma página vem vazia.

## Deep Dive

Rodei tudo no *DynamoDB Local*, com 50 usuários e 100 pedidos de cada um.

### O filtro que não economiza

```javascript
const open = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :user",
  FilterExpression: "#status = :open",
  ExpressionAttributeNames: { "#status": "status" },
  ExpressionAttributeValues: { ":user": "USER#1", ":open": "OPEN" },
  ReturnConsumedCapacity: "TOTAL"
}))
```

| Busca nos pedidos de um usuário | Leu | Voltou | Unidades |
|---|---|---|---|
| Sem filtro | 101 | 101 | 12 |
| Com filtro | 101 | **2** | **12** |
| Pedindo só um campo (`ProjectionExpression`) | 101 | 101 | 12 |

O filtro só reduz o que viaja na rede. E ele roda **depois** do `Limit`: com `Limit: 10`, lê 10 e filtra esses, então pode devolver zero, mesmo com resultados adiante. Em um `Scan` com filtro, 4 das 5 páginas vieram vazias.

Ele serve quando quase tudo que foi lido é usado.

### 1. Coloque o filtro na sort key

A ordem das partes importa: do mais geral para o mais específico.

| SK | O que você pode pedir |
|---|---|
| `ORDER#2026-03-15` | `begins_with(SK, "ORDER#2026-03")`: março |
| `Lisboa#1100` | `begins_with(SK, "Lisboa#")`: as lojas da cidade |

O março de um usuário custou 1,5 unidade, contra 12 de tudo. Termine o prefixo com o separador: `Lisboa` sem `#` também traria `Lisboa Norte`.

Não existe "termina com" nem "contém": `contains` na chave dá erro.

### 2. Um índice só com o que importa

Um item só entra em um índice se **tem** os campos da chave do índice. É uma vantagem: preencha só nos abertos.

```javascript
const item = {
  PK: "USER#1", SK: "ORDER#2026-12-24#77", status: "OPEN",
  GSI1PK: "OPEN", GSI1SK: "2026-12-24#77"
}
```

| Os 100 pedidos abertos da loja | Unidades |
|---|---|
| `Scan` com filtro | 586,5 |
| Índice esparso | **12** |

Quando o pedido fecha, remova os dois campos, e ele sai do índice.

### 3. Um índice com vários campos

Desde novembro de 2025, um índice aceita vários campos na chave, sem colar textos:

```javascript
const byState = {
  IndexName: "byState",
  KeySchema: [
    { AttributeName: "tenant", KeyType: "HASH" },
    { AttributeName: "region", KeyType: "HASH" },
    { AttributeName: "status", KeyType: "RANGE" },
    { AttributeName: "at", KeyType: "RANGE" }
  ],
  Projection: { ProjectionType: "ALL" }
}
```

| Busca | Resultado |
|---|---|
| `tenant`, `region` e `status` | funciona |
| Só `tenant` | erro: todos os `HASH` são obrigatórios |
| `tenant`, `region` e `at`, sem `status` | erro: não dá para pular um |

Em um índice novo, prefira isto ao campo colado. Cada campo continua com o seu tipo, e não há cópia para esquecer.

### Filtros escolhidos pelo usuário

Uma tela com dez filtros opcionais não combina com DynamoDB: cada combinação seria um índice. Mande os dados para um serviço de busca, ou use SQL.

## Trade-offs

- **Cada índice é uma cópia, paga:** uma escrita que toca o índice consumiu 2 unidades em vez de 1.
- **O índice vem atrasado,** em geral por milissegundos, e não aceita leitura forte.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 13, "Strategies for filtering", p. 209-232](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, Take Advantage of Sparse Indexes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-indexes-general-sparse-indexes.html) - doc
- [AWS Documentation, Best Practices for Using Sort Keys to Organize Data](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-sort-keys.html) - doc
- [AWS Documentation, Overloading Global Secondary Indexes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-gsi-overloading.html) - doc
- [AWS What's New, Amazon DynamoDB now supports multi-attribute composite keys in global secondary indexes (November 2025)](https://aws.amazon.com/about-aws/whats-new/2025/11/amazon-dynamodb-multi-attribute-composite-keys-global-secondary-indexes) - doc
- [AWS Documentation, Best Practices for Using Secondary Indexes in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-indexes.html) - doc
- [AWS Documentation, Filter Expressions for Query and Scan](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.FilterExpression.html) - doc
