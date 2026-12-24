---
version: 1.1
updatedAt: 2026-12-24
title: "Escolhendo uma Shard Key no MongoDB: Distribuições Ascendentes, Hashed e por Zonas"
summary: Três perguntas para escolher a chave que divide os dados, e como corrigir uma escolha ruim.
---
## Objective

A chave do shard decide em qual servidor cada documento fica. Com a data como chave, no meu teste, os 40.000 documentos foram para **o mesmo servidor**, e o outro ficou vazio. Esta lição dá três perguntas para escolher bem, e mostra como corrigir uma escolha ruim.

## Use Cases

- Escolher a chave antes de dividir uma coleção.
- Entender por que só um shard trabalha.
- Trocar uma chave que deu errado.

## Deep Dive

Rodei tudo com MongoDB 8.3 e dois shards.

### Três perguntas

1. **Tem muitos valores diferentes?** `country` tem poucos: os dados de um país não podem ser divididos.
2. **Um valor se repete demais?** Se um cliente tem metade dos pedidos, o shard dele tem metade do trabalho.
3. **Cresce sempre?** Datas e `ObjectId` vão sempre para o fim, e o fim está em um só shard.

E mais uma, a mais importante para a leitura: **ela está nas suas buscas mais comuns?** Se não, cada uma vai a todos os shards.

### Os três tipos

| Chave | Distribuição (40.000) | Busca por `user` | Faixa |
|---|---|---|---|
| `{ at: 1 }`, uma data | **40.000 e 0** | todos | um |
| `{ user: "hashed" }` | 20.140 e 19.860 | um | todos |
| `{ user: 1, at: 1 }` | depende dos usuários | um | um, dentro de um usuário |

A primeira é o erro clássico: o MongoDB pode mover os dados velhos depois, mas todas as escritas novas continuam indo para o mesmo lugar.

A terceira é a mais útil na prática: "os últimos pedidos deste cliente" vai a um shard, já em ordem. E, como a data também separa, um cliente grande pode ser dividido.

### Como o hash espalha

Valores parecidos vão para lugares distantes. O cálculo abaixo é uma ilustração, e não o do MongoDB:

```viz
type: formula
capacity = 6
chunkSize = 4294967296 / capacity
slot = floor((hash(item) + 2147483648) / chunkSize)
---
aliceroberts
bjornsvensson
carlos_mendes
dpatel
emma.wu
fatima_zahra
```

### O que a chave impede

- **Índices únicos** precisam começar pela chave. Uma chave hash não garante valores únicos.
- **O campo pode faltar**, e conta como `null`: todos esses vão para o mesmo lugar.
- **O valor pode ser mudado**, e o documento passa para outro shard. É mais lento que um update comum.

### Perto do usuário

As zonas prendem uma faixa da chave a certos shards. Serve para manter os dados de um país naquele país:

```javascript
sh.addShardToZone("s1", "EU")
sh.updateZoneKeyRange("app.customers", { country: "PT", user: MinKey() }, { country: "PT", user: MaxKey() }, "EU")
```

### Escolhi errado. E agora?

| Comando | Faz |
|---|---|
| `refineCollectionShardKey` | acrescenta um campo no fim da chave. Rápido, não move nada |
| `reshardCollection` | troca a chave inteira, com a aplicação rodando |

```javascript
db.adminCommand({ reshardCollection: "app.orders", key: { user: "hashed" } })
```

Por padrão, leva **pelo menos 5 minutos**, mesmo com poucos dados. Ele reescreve tudo, então precisa de disco livre, e no fim bloqueia as escritas por um instante (até 2 segundos). Os meus 40.000 documentos saíram de "todos em um" para 20.140 e 19.860.

Antes de escolher, o comando `analyzeShardKey` avalia uma candidata com os seus dados reais.

## Trade-offs

- **Não existe chave perfeita.** Escolha para a busca mais frequente, e aceite que as raras vão a todos.
- **Hash quando as buscas são de um item por vez.** Composta quando você lista itens do mesmo dono.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulo 16, "Choosing a Shard Key", p. 340-359](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/): doc
- [MongoDB Documentation: Choose a Shard Key](https://www.mongodb.com/docs/manual/core/sharding-choose-a-shard-key/): doc
- [MongoDB Documentation: Hashed Sharding](https://www.mongodb.com/docs/manual/core/hashed-sharding/): doc
- [MongoDB Documentation: Ranged Sharding](https://www.mongodb.com/docs/manual/core/ranged-sharding/): doc
- [MongoDB Documentation: Shard Keys (cardinality, frequency, monotonicity)](https://www.mongodb.com/docs/manual/core/sharding-shard-key/): doc
- [MongoDB Documentation: Reshard a Collection (reshardCollection)](https://www.mongodb.com/docs/manual/core/sharding-reshard-a-collection/): doc
- [MongoDB Documentation: Refine a Shard Key (refineCollectionShardKey)](https://www.mongodb.com/docs/manual/core/sharding-refine-a-shard-key/): doc
- [MongoDB Documentation: Zones and Zone Sharding](https://www.mongodb.com/docs/manual/core/zone-sharding/): doc
- [MongoDB Documentation: Sharded Cluster Balancer](https://www.mongodb.com/docs/manual/core/sharding-balancer-administration/): doc
- [MongoDB Documentation: Data Partitioning with Chunks](https://www.mongodb.com/docs/manual/core/sharding-data-partitioning/): doc
- [MongoDB Documentation: Hashed Indexes](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-hashed/): doc
- [MongoDB Documentation: Shard a GridFS Data Store](https://www.mongodb.com/docs/manual/tutorial/shard-gridfs-data/): doc
