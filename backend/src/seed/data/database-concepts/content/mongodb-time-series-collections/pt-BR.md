---
version: 1.1
updatedAt: 2026-12-24
title: "Coleções de Séries Temporais no MongoDB: Buckets, Granularidade e o Que Você Abre Mão"
summary: A coleção do MongoDB para medidas: menos disco, médias rápidas e o campo errado que estraga tudo.
---
## Objective

Para medidas que chegam o tempo todo, como as de sensores, o MongoDB tem uma coleção especial. No meu teste, ela usou 60 vezes menos disco e calculou médias 13 vezes mais rápido. Mas, com um campo errado na configuração, ficou **pior** que uma coleção comum. Esta lição mostra a diferença.

## Use Cases

- Guardar medidas de sensores ou de servidores.
- Calcular a média por hora ou por dia.
- Apagar medidas velhas sozinho.

## Deep Dive

Rodei tudo com MongoDB 8.3 e 200.000 medidas, de 20 sensores.

### Criar

```javascript
db.createCollection("readings", {
  timeseries: { timeField: "at", metaField: "sensor", granularity: "seconds" },
  expireAfterSeconds: 60 * 60 * 24 * 90
})

db.readings.insertOne({ at: new Date(), sensor: { id: 3, room: "A" }, temperature: 21.4 })
```

| Campo | O que é |
|---|---|
| `timeField` | quando. Obrigatório, e do tipo `Date` |
| `metaField` | **quem** mediu. Quase nunca muda |
| Os outros | os valores medidos |

O `expireAfterSeconds` apaga sozinho: aqui, depois de 90 dias.

### Por que fica menor

Ela junta as medidas do mesmo sensor, no mesmo período, em um bloco. Os nomes dos campos são gravados uma vez, e só as diferenças entre os valores são guardadas.

| | Disco | Blocos | Média por hora de um sensor |
|---|---|---|---|
| Coleção comum | 5,57 MB | | 27 ms |
| Série temporal | **0,09 MB** | 1.120 | **2 ms** |
| Série temporal, `metaField` errado | 6,74 MB | 200.000 | 41 ms |

Os meus valores se repetem muito, então o ganho de disco com dados reais será menor. O que importa é a proporção entre as linhas.

### O erro que estraga tudo

Na última linha, coloquei no `metaField` um identificador que muda a **cada medida**. Cada bloco ficou com uma medida só. No `metaField`, coloque só o que identifica a origem: o sensor, a sala, o servidor. O número do pedido, o usuário e o valor ficam fora.

### Calcular

```javascript
db.readings.aggregate([
  { $match: { "sensor.id": 3, at: { $gte: ISODate("2026-12-01") } } },
  { $group: { _id: { $dateTrunc: { date: "$at", unit: "hour" } }, average: { $avg: "$temperature" } } },
  { $sort: { _id: 1 } }
])
```

Já existe um índice por sensor e tempo, sem você criar.

Para horas sem medida, o `$densify` cria os pontos que faltam e o `$fill` preenche o valor: entre 1 e 4, com duas horas faltando, deu 2 e 3.

### O que ela não faz

| Tentei | Resultado |
|---|---|
| `updateMany` com filtro por um valor medido | erro: só pelo `metaField` |
| Um índice único | erro: não suportado |
| Inserir a mesma medida duas vezes | **gravou as duas** |
| Sem o campo de tempo | erro |

A terceira merece atenção: se o sensor reenvia depois de uma falha, você terá repetidas. Trate ao receber, ou ao calcular.

A `granularity` só pode ser aumentada (de `seconds` para `minutes`), nunca diminuída. Escolha a mais próxima do intervalo das suas medidas.

## Trade-offs

- **Um evento não é uma medida.** Se você vai corrigi-lo depois, como um pedido, use uma coleção comum.
- **Muitos dados, e SQL?** O TimescaleDB, no PostgreSQL, ou o ClickHouse são mais indicados. Esta coleção vai bem quando o MongoDB já está em uso.

## Documentation Links

- [MongoDB Documentation: Time Series Collections](https://www.mongodb.com/docs/manual/core/timeseries-collections/): doc
- [MongoDB Documentation: Time Series Collection Limitations](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-limitations/): doc
- [MongoDB Documentation: Set Granularity for Time Series Data](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-granularity/): doc
- [MongoDB Documentation: About Time Series Data (bucketing e o bucket catalog)](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-bucketing/): doc
- [MongoDB Documentation: Create and Query a Time Series Collection (referência de campos)](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-procedures/): doc
- [MongoDB Documentation: Time Series Collections Considerations (metaField, cardinalidade, granularidade)](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-considerations/): doc
- [MongoDB Documentation: Best Practices for Time Series Collections](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-best-practices/): doc
- [MongoDB Documentation: Set up Automatic Removal for Time Series Collections (TTL)](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-automatic-removal/): doc
- [MongoDB Documentation: Aggregation and Operator Considerations for Time Series](https://www.mongodb.com/docs/manual/core/timeseries/timeseries-aggregations-operators/): doc
