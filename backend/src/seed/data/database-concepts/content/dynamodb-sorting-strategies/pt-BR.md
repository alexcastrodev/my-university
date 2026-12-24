---
version: 1.2
updatedAt: 2026-12-24
title: "Estratégias de Ordenação no DynamoDB: ScanIndexForward, Zero-Padding, e Sort Keys Hierárquicas"
summary: Como o DynamoDB ordena texto, as ordens que dão errado e como escrever boas sort keys.
---
## Objective

O DynamoDB só ordena pela sort key, e ordena texto byte a byte. Para ele, `"10"` vem antes de `"9"`, e `"Zé"` antes de `"ana"`. Esta lição mostra as ordens erradas que obtive, e como escrever chaves que ordenam bem.

## Use Cases

- Mostrar os mais recentes primeiro.
- Ordenar por número, por data ou por nome.
- Gerar identificadores que já vêm em ordem.

## Deep Dive

Rodei tudo no *DynamoDB Local*.

### Não existe `ORDER BY`

A ordem é a da sort key, do menor para o maior. Para o contrário, `ScanIndexForward: false`:

```javascript
const last = await db.send(new QueryCommand({
  TableName: "app",
  KeyConditionExpression: "PK = :user AND begins_with(SK, :order)",
  ExpressionAttributeValues: { ":user": "USER#1", ":order": "ORDER#" },
  ScanIndexForward: false,
  Limit: 10
}))
```

Para ordenar por outro campo, crie um índice com ele na sort key.

### Quatro ordens que dão errado

| Gravei | Voltou | Certo |
|---|---|---|
| `"9" "10" "100" "2"` | 10, 100, 2, 9 | zeros à esquerda: `0009` |
| `2026-12-1`, `2026-2-10` | dezembro antes de fevereiro | sempre dois dígitos: `2026-02-10` |
| `ana Bia Zé élio carlos` | Bia, Zé, ana, carlos, élio | guarde uma cópia sem acentos, em minúsculas |
| `10:00-03:00`, `11:00Z` | a primeira veio antes, mas é 13:00Z | sempre em UTC |

Uma chave do tipo **número** ordena certo sem zeros. Os zeros só são necessários quando o número está no meio de um texto, como `ISSUE#0042`. Escolha a largura com folga: quando ela acaba, a ordem quebra de novo.

### Datas

Use `new Date().toISOString()`: sempre UTC, e sempre com o mesmo número de dígitos. É legível, e ordena bem.

### Dois no mesmo instante

Se dois pedidos têm a mesma `PK` e a mesma data na `SK`, o segundo **substitui** o primeiro, sem erro. Acrescente um identificador: `ORDER#2026-12-24T10:00:00.000Z#77`.

Ou use um identificador que já contém a hora, como UUID v7 ou ULID. Eles ordenam pela criação, e não se repetem. O UUID comum (v4) é aleatório: não ordena.

### Um campo que muda

`updatedAt` ou `score` não podem estar na chave da tabela: mudar dá erro (`This attribute is part of the key`). Coloque em um **índice**: ali o DynamoDB move o item para você.

### O pai primeiro, ou por último

Na mesma partição, o pai e os filhos precisam estar do lado certo:

| SK | Você pede | Vem |
|---|---|---|
| `#META`, `USER#ana`, `USER#bia` | em ordem | a organização, e depois os usuários |
| `CUSTOMER`, depois `ORDER#...` | em ordem | o cliente, e os pedidos **mais antigos** |

Para o cliente com os **mais recentes**, o pai precisa vir depois dos filhos: use `ORDER#...` e `PROFILE`, e leia ao contrário. Como `P` vem depois de `O`, o perfil é o primeiro.

## Trade-offs

- **O ranking do sistema inteiro** precisa de uma só partição no índice, que tem limite de tráfego. Para jogos muito ativos, use Redis.
- **O usuário quer ordenar por qualquer coluna?** Traga tudo para a memória, se for pouco, ou use SQL.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 14, "Strategies for sorting", p. 234-252](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, Query (API Reference), ScanIndexForward and sort-order semantics](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_Query.html) - doc
- [AWS Documentation, Best Practices for Using Sort Keys to Organize Data](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-sort-keys.html) - doc
- [AWS Database Blog, Effective data sorting with Amazon DynamoDB](https://aws.amazon.com/blogs/database/effective-data-sorting-with-amazon-dynamodb/) - doc
- [AWS Documentation, Key Condition Expressions for the Query Operation](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.KeyConditionExpressions.html) - doc
- [Segment, ksuid: K-Sortable Globally Unique IDs](https://github.com/segmentio/ksuid) - doc
- [ULID Specification, Universally Unique Lexicographically Sortable Identifier](https://github.com/ulid/spec) - doc
