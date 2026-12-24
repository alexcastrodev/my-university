---
version: 1.1
updatedAt: 2026-12-24
title: "Arquitetura de Sharding do MongoDB: mongos, Config Servers e Shards"
summary: Como o MongoDB divide uma coleção entre servidores, quais buscas vão a todos e o que para quando um cai.
---
## Objective

O sharding divide uma coleção entre vários servidores, quando um não basta mais. A busca que inclui a chave da divisão vai a um servidor. A que não inclui vai a **todos**, e para quando qualquer um deles está fora. Esta lição mostra as peças e testa uma falha.

## Use Cases

- Saber se você já precisa de sharding.
- Entender por que algumas buscas ficaram mais lentas depois.
- Prever o que para quando um shard cai.

## Deep Dive

Rodei tudo com MongoDB 8.3 e dois shards.

### As peças

```mermaid
flowchart LR
    A["Aplicação"] --> M["mongos<br/>o roteador"]
    C["Config servers<br/>quem tem o quê"] --> M
    M -->|"com a chave"| S1["Shard 1<br/>um replica set"]
    M -->|"sem a chave: todos"| S2["Shard 2<br/>um replica set"]
```

| Peça | Faz |
|---|---|
| Shard | guarda uma parte dos dados. É um replica set inteiro |
| `mongos` | recebe a busca e encaminha. A aplicação só fala com ele |
| Config servers | guardam o mapa de quem tem o quê |

Em produção, com três nós em cada, dois shards já pedem 9 servidores, além dos `mongos`. É muita máquina para cuidar.

### Dividir uma coleção

```javascript
sh.shardCollection("app.orders", { user: "hashed" })
```

40.000 documentos ficaram divididos em 20.140 e 19.860. A divisão acontece em faixas da chave, os *chunks* (até 128 MB, por padrão), e um processo chamado *balancer* os move sozinho para manter os shards parecidos.

Uma coleção para a qual você não faz isso fica inteira em um só shard.

### Um shard, ou todos?

```javascript
db.orders.find({ user: "u5" }).explain().queryPlanner.winningPlan.stage
```

| Busca | Vai a |
|---|---|
| `{ user: "u5" }`, a chave | `SINGLE_SHARD`: um |
| `{ country: "PT" }` | `SHARD_MERGE`: todos |
| uma faixa de `user`, com chave hash | `SHARD_MERGE`: todos |

Uma busca que vai a todos não fica mais rápida com mais shards. Se a maioria das suas é assim, a chave está errada.

### Um shard caiu

O shard 2 caiu, inteiro:

| Busca | Resultado |
|---|---|
| 6 buscas pela chave | 3 responderam, 3 falharam |
| Sem a chave | **erro**, mesmo com metade dos dados disponível |
| Sem a chave, com `allowPartialResults: true` | responde com o que há |

Por isso cada shard precisa ser um replica set.

### O que muda na aplicação

- Um índice único precisa começar pela chave do shard. Um e-mail único, em uma coleção dividida por `user`, é recusado (`CannotCreateIndex`).
- Uma transação entre shards funciona, mas é mais lenta.
- Cuidado com junções: o `$lookup` pode precisar perguntar a todos os shards.

### Você precisa disso?

Antes, nesta ordem: os índices certos, uma máquina maior, apagar ou arquivar dados velhos. Um replica set com alguns terabytes é comum. Divida quando os dados em uso não cabem na memória da maior máquina que você aceita pagar, ou quando as escritas passam de um primário.

## Trade-offs

- **Dá para voltar atrás** (`unshardCollection`, desde a versão 8.0), mas mover tudo leva tempo e disco.
- **A decisão mais importante é a chave.** Veja `mongodb-choosing-a-shard-key`.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulos 14-15, "Introduction to Sharding" e "Configuring Sharding", p. 289-317](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/): doc
- [MongoDB Documentation: Sharded Cluster Components](https://www.mongodb.com/docs/manual/core/sharded-cluster-components/): doc
- [MongoDB Documentation: Config Servers](https://www.mongodb.com/docs/manual/core/sharded-cluster-config-servers/): doc
- [MongoDB Documentation: Sharded Cluster Query Routing (mongos)](https://www.mongodb.com/docs/manual/core/sharded-cluster-query-router/): doc
- [MongoDB Documentation: Sharded Cluster Balancer](https://www.mongodb.com/docs/manual/core/sharding-balancer-administration/): doc
- [MongoDB Documentation: Data Partitioning with Chunks](https://www.mongodb.com/docs/manual/core/sharding-data-partitioning/): doc
- [MongoDB Documentation: Modify Range Size in a Sharded Cluster](https://www.mongodb.com/docs/manual/tutorial/modify-chunk-size-in-sharded-cluster/): doc
- [MongoDB Documentation: Convert a Replica Set to a Sharded Cluster](https://www.mongodb.com/docs/manual/tutorial/convert-replica-set-to-replicated-shard-cluster/): doc
