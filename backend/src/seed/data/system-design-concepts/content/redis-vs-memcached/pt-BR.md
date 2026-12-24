---
version: 1.1
updatedAt: 2026-12-24
title: "Redis vs. Memcached: Escolhendo um Cache em Memória"
description: "Com a configuração padrão, o Memcached atendeu 542 mil operações por segundo e o Redis 198 mil. Com uma opção, o Redis chegou a 537 mil. O que muda de verdade entre os dois, e quando cada um faz sentido."
difficulty: Intermediate
readingTime: 5
tags:
  - Caching
  - Redis
  - Memcached
  - Scalability
prerequisites:
  - Caching Strategies and CDNs
  - Basic hash table and consistent hashing concepts
related:
  - label: Caching Strategies and CDNs
    slug: caching-strategies-and-cdns
  - label: Consistent Hashing
    slug: consistent-hashing
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: Rate Limiting
    slug: rate-limiting
---

## Visão Geral

Medi os dois na mesma máquina. O Memcached atendeu **542 mil** operações por segundo, e o Redis, **198 mil**. Depois liguei uma opção do Redis, e ele chegou a **537 mil**.

A velocidade quase nunca decide. Um pedido da sua aplicação não vai notar a diferença. Esta lição mostra o que decide.

Usei o Redis 8.12 e o Memcached 1.6, com valores de 100 bytes, 200 conexões e 1 escrita para cada 10 leituras.

## Os Números

| | Redis | Memcached |
|---|---|---|
| Operações por segundo, padrão | 198 mil | **542 mil** |
| Com 4 threads de rede no Redis (`io-threads 4`) | 537 mil | |
| 1 milhão de chaves de 100 bytes | 152 MB | 164 MB |
| Maior valor, por padrão | 512 MB | 1 MB |

O Memcached usa várias threads desde o começo. O Redis executa os comandos em **uma**, e desde a versão 6 pode dividir o trabalho de rede.

A ideia antiga de que o Memcached gasta menos memória não apareceu neste teste.

## Um Comando por Vez

Como o Redis executa um comando por vez, um lento para todo mundo:

```mermaid
flowchart LR
    A["HGETALL com 3 milhões de campos"] --> T["Uma thread"]
    B["PING"] -->|"espera"| T
    T --> R["PING respondido em 220 ms"]
```

Evite em produção: `KEYS *`, ler uma coleção gigante de uma vez e scripts longos. Use `SCAN` e `HSCAN`, que trazem em partes.

A mesma característica tem um lado bom: cada comando é **atômico**. O `INCR` nunca perde uma soma.

## A Diferença Real: O Que Cada Um Sabe Fazer

O Memcached guarda um texto e o devolve. O Redis tem tipos:

| Necessidade | Redis | Memcached |
|---|---|---|
| Cache de páginas e consultas | sim | sim |
| Contador | `INCR` | `incr` |
| Mudar um campo de um objeto | `HINCRBY` | ler tudo, mudar e gravar |
| Ranking | conjunto ordenado | não |
| Fila, publicar mensagens | lista, stream | não |
| Trava com prazo | `SET key value NX PX 5000` | `add`, mais simples |
| Guardar depois de reiniciar | sim, se configurado | não, no uso comum |
| Réplica e troca automática de servidor | sim | não |

Se você precisa de uma das últimas linhas, a decisão está tomada.

## O Que Configurar em Qualquer Caso

**Um limite de memória.** O Redis vem sem limite, e cresce até o sistema matá-lo. E o padrão dele, ao chegar no limite, é **recusar escritas**. Para um cache:

```conf
maxmemory 2gb
maxmemory-policy allkeys-lru
```

O Memcached vem com 64 MB e apaga os menos usados.

**Prazo em cada chave**, com um pouco de variação, para não vencerem todas juntas.

**Não confie que o dado estará lá.** Sem persistência, depois de reiniciar o Redis voltou com **zero** chaves. Se a aplicação não funciona com o cache vazio, ele não é um cache: é um banco sem backup.

**Não o exponha na internet.** Use senha e uma rede privada.

## Qual Escolher

- **Redis** para quase todos: faz o que o outro faz, e no dia em que você precisar de um ranking ou uma fila, já está lá.
- **Valkey** é uma continuação do Redis 7.2 com licença BSD, compatível nos comandos comuns. Muitas nuvens o oferecem por um preço menor.
- **Memcached** quando você só precisa de um cache simples, muito grande, e quer usar muitos processadores sem configurar nada.
- **Nenhum**, se o banco responde em 2 ms: um cache traz dado velho e mais um sistema.

## Trade-offs

- **Redis**: muitas funções, e um comando lento para os outros.
- **Memcached**: simples e rápido, e só um cache.
- **Meu teste** é de uma máquina e valores pequenos. Meça com os seus.

## Perguntas de Entrevista

- Por que um comando lento afeta todos os usuários do Redis?
- O que acontece no Redis, por padrão, quando a memória acaba?
- O que você perde ao usar o Redis como único lugar de um dado?
- Quando você escolheria o Memcached?

## Referências

- [Redis Documentation — Redis data types](https://redis.io/docs/latest/develop/data-types/)
- [Redis Documentation — Persistence (RDB and AOF)](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/)
- [Redis Documentation — Redis Cluster specification](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/)
- [Rajesh Nishtala et al. — "Scaling Memcache at Facebook" (NSDI 2013)](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)
- [Martin Kleppmann — "How to do distributed locking" (on Redlock's correctness gaps)](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html)
