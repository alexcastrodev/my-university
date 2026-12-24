---
version: 1.2
updatedAt: 2026-12-24
title: "Fundamentos de Particionamento e Cluster no Redis"
summary: Como o Redis Cluster divide as chaves, o que muda no código e quando a perda de uma parte para tudo.
---
## Objective

Quando os dados não cabem em uma máquina, o Redis Cluster divide as chaves entre várias. O preço é que comandos com várias chaves só funcionam se elas estão no mesmo servidor. Esta lição monta um cluster de seis, derruba servidores e mostra quando **tudo** para por causa de uma parte.

## Use Cases

- Descobrir se você precisa mesmo de um cluster.
- Escolher os nomes das chaves para elas ficarem juntas.
- Saber o que acontece quando um servidor cai.

## Deep Dive

Rodei tudo com Redis 8.12, com três principais e três réplicas.

### 16.384 gavetas

Cada chave vai para uma gaveta (slot), calculada pelo nome. Cada principal cuida de uma parte das gavetas. Mude os nomes e veja para onde vão:

```viz
type: formula
capacity = 16384
slot = redisClusterSlot(item)
---
session:alice
{user1000}.profile
{user1000}.orders
cart:9981
foo
leaderboard:global
```

A parte entre `{ }` é a única que conta. Então `{user:7}:cart` e `{user:7}:orders` ficam juntas, e `user:7:cart` vai para outro lugar.

### O que muda no seu código

| Comando | Resposta |
|---|---|
| `GET a` no servidor errado | `MOVED 15495 172.27.0.4:6379` |
| `MSET a 1 b 2` | `CROSSSLOT Keys in request don't hash to the same slot` |
| `MSET {u7}:a 1 {u7}:b 2` | OK |

A primeira, a biblioteca resolve, no modo cluster: ela aprende o endereço e vai ao lugar certo. A segunda é com você. Vale para `MULTI`, scripts e operações entre sets.

Não coloque tudo no mesmo `{ }`: tudo iria para um servidor só, e você teria um cluster de um.

### Criar

```bash
redis-cli --cluster create 10.0.0.1:6379 10.0.0.2:6379 10.0.0.3:6379 \
  10.0.0.4:6379 10.0.0.5:6379 10.0.0.6:6379 --cluster-replicas 1
redis-cli --cluster check 10.0.0.1:6379
```

Desde a versão 8.4, o Redis **se recusa a iniciar** em modo cluster se a porta interna, por onde os servidores conversam, não estiver protegida. A melhor saída é `tls-cluster yes`, com certificados. Se um firewall já fecha essa porta para fora, a própria mensagem indica `cluster-bus-port-protected-mode no`.

### Um servidor cai

Matei um principal, com um programa escrevendo nele o tempo todo. Foram **8,1 segundos** sem escrever naquela parte, e a réplica assumiu sozinha. Isso foi com `cluster-node-timeout 5000`; o padrão é 15.000, e demora mais.

### Um principal e a réplica dele caem

Os outros servidores estavam saudáveis, e mesmo assim:

```text
CLUSTERDOWN The cluster is down
```

**Todas** as chaves pararam, até as dos servidores saudáveis. Esse é o padrão, `cluster-require-full-coverage yes`. Para um cache, mude para `no`: o resto continua, e só a parte que falta dá erro.

E nunca coloque um principal e a réplica dele na mesma máquina.

### Você precisa mesmo?

| Problema | Tente antes |
|---|---|
| Falta memória | prazos, formato compacto, uma máquina maior |
| Muitas leituras | réplicas |
| Não parar em uma falha | Sentinel, mais simples (veja `redis-sentinel-for-high-availability`) |
| Muitas escritas, ou centenas de GB | **cluster** |

## Trade-offs

- **A replicação é assíncrona.** Uma troca pode perder as últimas escritas confirmadas.
- **Uma chave muito acessada não se divide.** Ela fica em um servidor só, seja qual for o tamanho do cluster.
- **Mover gavetas funciona com tudo no ar,** mas faça fora do pico. O `redis-cli --cluster reshard` cuida disso.

## Documentation Links

- [Vinicius Da Silva, Henrique Cassela, Adhitya Rachman Nugraha, Naga Venkata Sudheer Yaramada, "Redis Essentials" (Packt Publishing, 2015), Chapter 8, "Scaling Redis (Beyond a Single Instance)", Partitioning through Automatic sharding with twemproxy, p. 148-168; Chapter 9, "Redis Cluster and Redis Sentinel", full chapter, p. 169-196](https://www.packtpub.com/product/redis-essentials/9781784392503) - doc
- [Redis Documentation: Scale with Redis Cluster](https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/) - doc
- [Redis Documentation: Redis Cluster specification (hash slots, hash tags, CRC16)](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/) - doc
- [Redis Documentation: High availability with Redis Sentinel](https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/) - doc
- [Redis Documentation: `redis-cli` cluster management mode](https://redis.io/docs/latest/develop/tools/cli/) - doc
