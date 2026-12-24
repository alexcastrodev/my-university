---
version: 1.1
updatedAt: 2026-12-24
title: "Tipos de Ação da API do DynamoDB: Operações de Item, Query, e Scan"
summary: O que Get, Query e Scan leem e cobram no DynamoDB, e os limites que dividem a resposta.
---
## Objective

A API do DynamoDB é pequena: operações em um item, `Query` e `Scan`. As três se parecem no código, e a diferença está na conta. Esta lição mostra o que cada uma lê, e os limites que dividem a sua resposta sem avisar.

## Use Cases

- Escolher a operação certa para cada busca.
- Achar um `Scan` caro escondido no código.
- Ler ou gravar muitos itens de uma vez.

## Deep Dive

Rodei tudo no *DynamoDB Local*, com uma tabela de 5.050 itens.

### Os três grupos

| Grupo | Você precisa | Custo |
|---|---|---|
| `Get`, `Put`, `Update`, `Delete` | da chave completa | um item |
| `Query` | da `PK` | o que lê naquela partição |
| `Scan` | de nada | **a tabela inteira** |

| Busca | Unidades |
|---|---|
| `Get` | 0,5 |
| `Query`, 10 itens | 1,5 |
| `Query`, 101 itens | 12 |
| `Scan` por um item | **586,5** |

O último achou 1 item. E 4 das 5 páginas dele vieram vazias.

### Cada resposta tem no máximo 1 MB

Vale para `Query` e `Scan`, e é contado **antes** do filtro. Sem tratar isso, você recebe uma parte dos dados e nenhum erro:

```javascript
import { paginateQuery } from "@aws-sdk/lib-dynamodb"

const items = []
for await (const page of paginateQuery({ client: db }, {
  TableName: "app",
  KeyConditionExpression: "PK = :user",
  ExpressionAttributeValues: { ":user": "USER#1" }
})) items.push(...page.Items)
```

### Muitos de uma vez

| Operação | Limite | Se um falha |
|---|---|---|
| `BatchGet` | 100 itens | devolve os outros |
| `BatchWrite` | 25 itens | **grava os outros** |
| `TransactGet`, `TransactWrite` | 100 itens | nenhum, e custa o dobro |

O `BatchWrite` não aceita condições nem `Update`, e recusa duas operações no mesmo item. E pode responder "ok" com trabalho faltando: olhe o `UnprocessedItems`, e mande esses de novo, com uma espera crescente.

### PartiQL: o SQL que engana

O DynamoDB aceita algo parecido com SQL:

```sql
SELECT * FROM app WHERE "status" = 'OPEN'
```

Parece uma busca com índice, mas sem a `PK` é um `Scan` da tabela inteira. E, como no SQL, colar o texto do usuário é perigoso: com `x' OR PK='X`, a minha busca devolveu itens que não deveria. Use parâmetros (`?`).

Dá para proibir: uma política de IAM com `dynamodb:FullTableScan` nega esse tipo.

### Quando o `Scan` está certo

- Uma tabela pequena, de configuração.
- Uma exportação ou uma migração, uma vez. Para a tabela inteira, a exportação para o S3 custa menos e não consome capacidade.

Em paralelo, com `Segment` e `TotalSegments`, 8 partes levaram 1,7 segundo contra 2,8 de uma. Na nuvem, controle a velocidade: ele disputa com os seus usuários.

## Trade-offs

- **Ache os `Scan`s na revisão de código.** Com poucos dados eles são rápidos, e ninguém percebe.
- **Peça as unidades** (`ReturnConsumedCapacity: "TOTAL"`) nos testes, e compare.

## Documentation Links

- [Alex DeBrie, "The DynamoDB Book", v1.0.1 (2020), Chapter 4, "The API", p. 62-76](https://www.dynamodbbook.com/) - doc
- [AWS Documentation, Working with Items: GetItem, PutItem, UpdateItem, DeleteItem](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/WorkingWithItems.html) - doc
- [AWS Documentation, Query API Reference (KeyConditionExpression)](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_Query.html) - doc
- [AWS Documentation, Scan API Reference](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/API_Scan.html) - doc
- [AWS Documentation, Batch Operations and Transactions](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis.html) - doc
- [AWS Documentation, PartiQL for DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ql-reference.html) - doc
- [AWS Documentation, Best Practices for Querying and Scanning Data](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-query-scan.html) - doc
