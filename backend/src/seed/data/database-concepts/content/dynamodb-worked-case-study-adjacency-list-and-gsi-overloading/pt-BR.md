---
version: 1.1
updatedAt: 2026-12-24
title: "Estudo de Caso Trabalhado do DynamoDB: Recriando o GitHub com Listas de Adjacência e Sobrecarga de GSI"
summary: Um desenho completo no DynamoDB, parecido com o GitHub: da lista de buscas até as chaves.
---
## Objective

Esta lição junta as anteriores em um desenho real: um site como o GitHub, com repositórios, issues, estrelas e organizações. Vamos da lista de buscas até as chaves, e vemos por que um só índice serve para coisas diferentes.

## Use Cases

- Ver um desenho completo antes de fazer o seu.
- Aprender a reaproveitar um índice para vários tipos.
- Praticar a leitura de uma tabela de chaves.

## Deep Dive

O desenho se baseia no exemplo do GitHub de *The DynamoDB Book*, de Alex DeBrie, simplificado.

### As buscas

| # | Busca |
|---|---|
| 1 | Um repositório, com as issues mais recentes |
| 2 | Uma issue, pelo número |
| 3 | Quem deu estrela a um repositório |
| 4 | Os repositórios de uma pessoa ou organização, por atualização |
| 5 | Os membros de uma organização |
| 6 | As organizações de uma pessoa |

### As chaves da tabela

| Item | PK | SK |
|---|---|---|
| Repositório | `REPO#ana#shop` | `REPO` |
| Issue | `REPO#ana#shop` | `ISSUE#0042` |
| Estrela | `REPO#ana#shop` | `STAR#bia` |
| Usuário ou organização | `ACCOUNT#acme` | `ACCOUNT` |
| Membro | `ACCOUNT#acme` | `MEMBER#bia` |

Teste cada busca:

- **Busca 1:** `PK = REPO#ana#shop`, `SK <= REPO`, em ordem contrária. Como `REPO` vem depois de `ISSUE`, o repositório vem primeiro, e depois as issues da mais nova para a mais velha. As estrelas (`STAR`) vêm depois de `REPO`, e ficam de fora.
- **Busca 2:** é a chave exata. Os zeros à esquerda mantêm a ordem: `0042` antes de `0100`.
- **Busca 3:** `begins_with(SK, "STAR#")`.
- **Busca 5:** `begins_with(SK, "MEMBER#")`.

```javascript
const { Items } = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :repo AND SK <= :last",
  ExpressionAttributeValues: { ":repo": "REPO#ana#shop", ":last": "REPO" },
  ScanIndexForward: false,
  Limit: 21
}))
```

Um pedido: o repositório e 20 issues.

### Um índice, dois usos

Faltam as buscas 4 e 6. Um só índice resolve as duas, porque cada tipo de item preenche os campos com algo diferente:

| Item | GSI1PK | GSI1SK |
|---|---|---|
| Repositório | `ACCOUNT#ana` | `REPO#2026-12-24T10:00:00Z` |
| Membro | `USER#bia` | `ORG#acme` |

Isso se chama *sobrecarregar* um índice. A data de atualização pode ficar aqui porque a chave de um **índice** pode mudar; na tabela, não poderia.

### Detalhes que fazem a diferença

- **Número da issue:** um contador no repositório, com `ADD`. Veja `dynamodb-additional-strategies-uniqueness-sequential-ids-pagination`.
- **Estrelas:** o item e o contador na mesma transação.
- **Só as issues abertas:** 20 leituras com filtro podem trazer 3. Use um índice só com as abertas.
- **Um repositório com um milhão de estrelas:** elas estão na mesma partição que as issues. Se isso importa, mova para `STARS#ana#shop`.

### E em SQL?

Seriam cinco tabelas, e cada busca uma linha com `JOIN`. A sétima busca, que alguém vai pedir amanhã, também seria uma linha. Aqui ela pode pedir outro índice e uma migração. É essa troca que você aceita.

## Trade-offs

- **A tabela de chaves é a documentação.** Sem ela, ninguém entende a tabela: guarde no repositório, ao lado do código.
- **Sobrecarregar economiza índices, e não trabalho.** Com poucos tipos, um índice por busca é mais claro.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 21, "Recreating GitHub's Backend", p. 369-412](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, Best Practices for Managing Many-to-Many Relationships (adjacency list, materialized graph)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-adjacency-graphs.html) - doc
- [AWS Documentation, Global Secondary Indexes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/GSI.html) - doc
- [AWS Documentation, DynamoDB Transactions (TransactWriteItems)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html) - doc
- [AWS Documentation, Best Practices for Designing and Using Partition Keys Effectively](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html) - doc
