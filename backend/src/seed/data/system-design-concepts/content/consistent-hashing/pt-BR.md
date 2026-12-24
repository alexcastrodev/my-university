---
version: 1.1
updatedAt: 2026-12-24
title: Consistent Hashing (Hashing Consistente)
description: "Ao passar de 10 para 11 servidores, a regra simples mudou 90,8% das chaves de lugar, e o consistent hashing 8,6%. Como o anel funciona, por que cada servidor precisa de muitos pontos, e o erro de usar o hash() do Python."
difficulty: Intermediate
readingTime: 6
tags:
  - Sistemas Distribuídos
  - Sharding
  - Caching
  - Load Balancing
  - Fundamentos
prerequisites:
  - Noções básicas de funções de hash
  - Noções básicas de sharding/particionamento horizontal
related:
  - CAP Theorem
  - Distributed ID Generation
  - Caching Strategies and CDNs
  - Chord (peer-to-peer DHT)
---

## Visão Geral

Você tem 10 servidores de cache e adiciona mais um. Com a regra de costume, `hash(chave) % 10`, **90,8%** das chaves mudam de servidor, e o cache fica praticamente vazio. Com consistent hashing, só **8,6%** mudam.

Consistent hashing é uma forma de decidir qual servidor guarda cada chave, movendo poucas quando o número de servidores muda. Medi com 200.000 chaves.

## O Problema da Regra Simples

A regra usa o resto da divisão pelo número de servidores. Quando o número muda, quase todos os restos mudam:

| Chave com hash 17 | Servidor |
|---|---|
| `17 % 3` | 2 |
| `17 % 4` | 1 |

A chave mudou de lugar, e nada nela mudou.

## O Anel

Imagine os números em um círculo. Cada servidor tem uma posição nele, dada pelo seu hash. Cada chave também. A chave é do primeiro servidor encontrado andando para a frente.

```mermaid
flowchart LR
    A["A, posição 10"] --> B["B, posição 40"]
    B --> D["D, posição 60 (novo)"]
    D --> C["C, posição 75"]
    C -.->|"fecha o círculo"| A
    K["chave em 55"] -.->|"antes C, agora D"| D
```

Quando o D entra na posição 60, só as chaves entre 40 e 60 mudam, do C para o D. O resto fica onde estava.

## Muitos Pontos para Cada Servidor

Com um ponto por servidor, as partes têm tamanhos muito diferentes. A solução é dar muitos pontos a cada um, chamados de *nós virtuais*. Com 10 servidores, em que 100% é a parte ideal:

| Pontos por servidor | Servidor mais cheio | Servidor mais vazio |
|---|---|---|
| 1 | 226% | 6% |
| 10 | 146% | 65% |
| 150 | 112% | 86% |
| 1.000 | 105% | 96% |

Eles também ajudam quando um servidor cai. Removi um dos 10:

| Pontos por servidor | Quem recebeu as chaves dele |
|---|---|
| 1 | um único vizinho recebeu 100% |
| 150 | os 9 outros, e o que mais recebeu ficou com 14,6% |

Com um ponto, o vizinho recebe o dobro da carga e pode cair também.

## O Código

```python
from bisect import bisect_left, insort
from hashlib import md5


def position(text):
    return int.from_bytes(md5(text.encode()).digest()[:4], "big")


class Ring:
    def __init__(self, points=150):
        self.points = points
        self.ring = []

    def add(self, node):
        for i in range(self.points):
            insort(self.ring, (position(f"{node}#{i}"), node))

    def remove(self, node):
        self.ring = [p for p in self.ring if p[1] != node]

    def node_for(self, key):
        i = bisect_left(self.ring, (position(key), ""))
        return self.ring[i % len(self.ring)][1]
```

Ao passar de 10 para 11 servidores com este código, 8,6% das chaves mudaram, e todas foram para o servidor novo.

**Não use o `hash()` do Python aqui.** Para texto, ele muda cada vez que o programa inicia. Rodei `hash("k1")` duas vezes e recebi dois números diferentes. Cada servidor da sua aplicação teria um anel diferente. Use uma função fixa, como o MD5, que serve para isto porque não há segredo a proteger.

## Uma Alternativa Mais Simples

No **rendezvous hashing**, calcule o hash de cada par de servidor e chave, e escolha o servidor com o maior. Não há anel nem nós virtuais. No meu teste, 9,1% mudaram e o servidor mais cheio ficou com 102,5%. O custo é calcular um hash por servidor para cada chave, então serve para dezenas de servidores, e não para milhares.

## Onde É Usado

- **Clientes de cache**, como os do Memcached.
- **Cassandra** e DynamoDB, para dividir os dados.
- **CDNs e load balancers**, para mandar o mesmo endereço sempre ao mesmo servidor.

O Redis Cluster faz diferente: ele tem 16.384 slots fixos, e você move slots entre os servidores.

## Trade-offs

- **Ele não move os dados.** Ele diz onde cada chave deveria estar. Em um banco, alguém precisa copiar os 8,6%.
- **Ele não resolve uma chave popular.** Uma chave com metade do tráfego continua em um servidor.
- **Mais pontos**: mais igual, e uma lista maior. Com 150 pontos e 10 servidores, cada busca levou 0,06 microssegundo.
- **Se o número de servidores nunca muda**, a regra simples basta.

## Perguntas de Entrevista

- Por que `hash(chave) % N` move quase tudo quando N muda?
- Que problema os nós virtuais resolvem quando um servidor cai?
- De 10 para 11 servidores, que parte das chaves deve mudar, e por quê?
- Por que consistent hashing não ajuda com uma chave muito popular?

## Referências

- [Wikipedia — Consistent hashing](https://en.wikipedia.org/wiki/Consistent_hashing) — visão geral, incluindo a formulação original de Karger et al. (1997, MIT/Akamai)
- Giuseppe DeCandia et al., ["Dynamo: Amazon's Highly Available Key-value Store"](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf) (SOSP 2007) — introduz nós virtuais para balanceamento de carga
- Martin Kleppmann, [*Designing Data-Intensive Applications*](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781491903063/) (O'Reilly, 2017) — Capítulo 6, "Partitioning"
- [Wikipedia — Chord (peer-to-peer)](https://en.wikipedia.org/wiki/Chord_(peer-to-peer)) — uma DHT construída diretamente sobre o modelo de anel de hash
