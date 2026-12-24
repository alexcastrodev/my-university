---
version: 1.1
updatedAt: 2026-12-24
title: "Pipelines de Agregação no MongoDB: Estágios, Expressões e Acumuladores"
summary: Agrupar, somar e juntar coleções no MongoDB, etapa por etapa, e o que some sem avisar.
---
## Objective

A agregação é o `group by` e o `join` do MongoDB: os documentos passam por uma série de etapas. A ordem das etapas muda o resultado e o tempo, e um índice faltando deixou o mesmo `$lookup` mais de 100 vezes mais lento. Esta lição mostra as etapas mais usadas e as armadilhas delas.

## Use Cases

- Somar vendas por produto ou por mês.
- Juntar dados de duas coleções.
- Preparar uma tabela de resumo para um relatório.

## Deep Dive

Rodei tudo com MongoDB 8.3.

### Uma série de etapas

```javascript
db.orders.aggregate([
  { $match: { status: "paid" } },
  { $unwind: "$items" },
  { $group: { _id: "$items.product", sold: { $sum: "$items.quantity" } } },
  { $sort: { sold: -1 } },
  { $limit: 10 }
])
```

```mermaid
flowchart LR
    A["orders"] --> B["$match<br/>só os pagos"]
    B --> C["$unwind<br/>um documento por item"]
    C --> D["$group<br/>soma por produto"]
    D --> E["$sort e $limit<br/>os 10 maiores"]
```

| Etapa | Faz |
|---|---|
| `$match` | filtra |
| `$project`, `$set` | escolhem ou criam campos |
| `$unwind` | abre uma lista: um documento para cada item |
| `$group` | agrupa e soma |
| `$lookup` | traz de outra coleção |

Monte uma etapa por vez, olhando o resultado com um `$limit` no fim.

### A ordem importa

Com `$limit` antes do `$sort`, recebi 2, 1, 0: os maiores dos três primeiros, e não os três maiores. Limite depois de ordenar.

Coloque o `$match` primeiro, onde ele pode usar um índice. O MongoDB já move alguns sozinho: com um `$set` de outro campo antes do `$match`, ele ainda usou o índice.

### O `$lookup` precisa de um índice

Para 200 usuários, com 20.000 pedidos do outro lado:

| Índice no campo da outra coleção | Tempo |
|---|---|
| Sem | **576 ms** |
| Com | **5 ms** |

```javascript
db.orders.aggregate([
  { $match: { status: "paid" } },
  { $lookup: { from: "customers", localField: "customerId", foreignField: "_id", as: "customer" } },
  { $set: { customer: { $first: "$customer" } } }
])
```

O resultado é sempre uma lista, mesmo com um item só: é para isso o `$first`. Se você precisa de `$lookup` em toda tela, talvez os dados devessem estar juntos no documento.

### O que some sem avisar

- **O `$unwind` descarta** documentos com a lista vazia ou ausente. Para mantê-los: `{ path: "$items", preserveNullAndEmptyArrays: true }`.
- **O `$sum` ignora texto.** Com os valores `1`, `"2"` e um faltando, a soma foi **1**, sem erro, e a média também foi 1.

### Soma acumulada

```javascript
db.sales.aggregate([
  { $setWindowFields: {
      sortBy: { day: 1 },
      output: { total: { $sum: "$value", window: { documents: ["unbounded", "current"] } } }
  } }
])
```

### Guardar o resultado

| | O que faz com o destino |
|---|---|
| `$out` | **troca a coleção inteira**: o que estava lá some |
| `$merge` | atualiza ou insere, documento por documento |

Para um relatório que abre muito, agende um `$merge` e leia do resumo.

### Memória

Cada etapa tem um limite de 100 MB de memória. Acima dele, o MongoDB usa o disco sozinho (`allowDiskUseByDefault`) e fica lento. Um `$sort` seguido de um `$limit` guarda só os primeiros na memória: passou onde o mesmo `$sort` sem limite deu erro.

## Trade-offs

- **Um relatório pesado atrapalha a aplicação.** Execute em um secundário, ou fora do horário de pico.
- **Acima de umas dez etapas,** considere dividir com `$merge`: fica mais fácil de testar.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulo 7, "Introduction to the Aggregation Framework", p. 182-219](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/): doc
- [MongoDB Documentation: Aggregation Pipeline](https://www.mongodb.com/docs/manual/core/aggregation-pipeline/): doc
- [MongoDB Documentation: Aggregation Pipeline Stages](https://www.mongodb.com/docs/manual/reference/operator/aggregation-pipeline/): doc
- [MongoDB Documentation: Aggregation Pipeline Optimization](https://www.mongodb.com/docs/manual/core/aggregation-pipeline-optimization/): doc
- [MongoDB Documentation: Aggregation Pipeline Limits](https://www.mongodb.com/docs/manual/core/aggregation-pipeline-limits/): doc
- [MongoDB Documentation: `$unwind` (aggregation)](https://www.mongodb.com/docs/manual/reference/operator/aggregation/unwind/): doc
- [MongoDB Documentation: `$group` (aggregation)](https://www.mongodb.com/docs/manual/reference/operator/aggregation/group/): doc
- [MongoDB Documentation: `$merge` (aggregation)](https://www.mongodb.com/docs/manual/reference/operator/aggregation/merge/): doc
- [MongoDB Documentation: On-Demand Materialized Views](https://www.mongodb.com/docs/manual/core/materialized-views/): doc
- [MongoDB Atlas Documentation: `$search` aggregation stage](https://www.mongodb.com/docs/atlas/atlas-search/aggregation-stages/search/): doc
- [MongoDB Atlas Documentation: `$vectorSearch` aggregation stage](https://www.mongodb.com/docs/atlas/atlas-vector-search/vector-search-stage/): doc
