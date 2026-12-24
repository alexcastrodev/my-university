---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando um Key-Value Store Distribuído"
description: "Um banco chave-valor em 50 linhas sobreviveu a uma queda no meio de uma escrita. Por que o log vem antes de tudo, quanto custa cada confirmação no disco, e como ir de uma máquina para várias."
difficulty: Intermediate
readingTime: 5
tags:
  - Sistemas Distribuídos
  - NoSQL
  - Sharding
  - Tolerância a Falhas
  - Modelagem de Dados
prerequisites:
  - Consistent Hashing
  - CAP Theorem
  - Noções básicas de rede cliente-servidor
related:
  - label: Consistent Hashing
    slug: consistent-hashing
  - label: CAP Theorem
    slug: cap-theorem
  - label: "Read/Write Splitting and CQRS-Lite"
    slug: read-write-splitting-and-cqrs-lite
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - Polyglot Persistence
  - Consensus and Coordination Services
---

## Visão Geral

Escrevi um banco chave-valor com cerca de 50 linhas. Depois simulei uma queda no meio de uma escrita, deixando metade de um registro no arquivo. Ao abrir, ele percebeu, jogou fora a metade e continuou com as 100 chaves, todas certas.

A ideia é a do **Bitcask**, usado no Riak: um arquivo que só cresce e uma tabela na memória. Esta lição mostra como funciona, e o que muda quando há várias máquinas.

Os testes são em Node.js 24.

## Em uma Máquina

```mermaid
flowchart LR
    S["set k1 = 5"] --> F["Fim do arquivo: tamanho, verificação, dado"]
    S --> I["Memória: k1 está na posição 120"]
    G["get k1"] --> I
    I --> F
```

- **Gravar**: acrescente no fim do arquivo e anote a posição na memória.
- **Ler**: olhe a posição na memória e leia uma vez do disco.
- **Mudar uma chave**: grave de novo no fim. A antiga vira sobra.

```javascript
set(key, value) {
  const data = Buffer.from(JSON.stringify([key, value]));
  const head = Buffer.alloc(8);
  head.writeUInt32BE(crc32(data), 0);
  head.writeUInt32BE(data.length, 4);
  writeSync(this.file, Buffer.concat([head, data]));
  fsyncSync(this.file);
  this.index.set(key, { at: this.end + 8, size: data.length });
  this.end += 8 + data.length;
}
```

O `fsyncSync` pede ao sistema que leve os dados ao disco. Sem ele, "gravado" quer dizer "está na memória do sistema operacional", e uma falta de energia apaga.

| 2.000 escritas | Tempo |
|---|---|
| `fsync` em cada uma | 1.570 ms |
| `fsync` a cada 100 | 18,5 ms |
| Sem `fsync` | 1,4 ms |

É por isso que os bancos juntam as confirmações de vários clientes em uma só ida ao disco (*group commit*). Todos esperam um pouco, e ninguém perde.

## Depois de uma Queda

Ao abrir, o programa lê o arquivo do começo e refaz a tabela na memória. Se a **soma de verificação** de um registro não bate, ou o registro está incompleto, ele corta o arquivo ali.

Como cada registro tem o tamanho e a soma, uma escrita cortada no meio nunca é confundida com um dado válido.

## As Sobras

No meu teste, gravei 2.000 vezes em 100 chaves. O arquivo tinha 50.708 bytes, e só **2.608** eram de dados atuais. De vez em quando, copie os atuais para um arquivo novo e troque. É a **compactação**.

O limite deste projeto: todas as chaves precisam caber na memória, e não há busca por faixa. Uma [árvore LSM](oltp-storage-btrees-vs-lsm-trees) resolve os dois.

## Em Várias Máquinas

Quando uma máquina não basta, há quatro perguntas. Cada uma tem a própria lição:

| Pergunta | Resposta comum |
|---|---|
| Em que máquina está a chave? | [Hash consistente](consistent-hashing) |
| Quantas cópias? | 3, em lugares diferentes |
| Quantas precisam confirmar? | 2 de 3: veja [Replicação sem Líder](multi-leader-and-leaderless-replication) |
| E se duas pessoas mudarem juntas? | [Vetores de versão](logical-clocks-and-ordered-ids), ou um líder por chave |

As duas respostas da última linha são produtos muito diferentes. Com líder, o cliente vê um banco simples, que pode parar por alguns segundos em uma falha. Sem líder, ele nunca para, e a aplicação lida com duas versões.

## Na Vida Real

Não escreva o seu para produção. Use **Redis** ou Valkey para dados na memória, **RocksDB** dentro do seu programa, **DynamoDB** ou **Cassandra** para muitas máquinas, e **etcd** para configuração.

Escrever um pequeno é um ótimo estudo: mostra o que um banco promete quando diz "gravado".

## Trade-offs

- **`fsync` sempre**: nada confirmado se perde, e cada escrita espera o disco.
- **`fsync` de vez em quando**: rápido, e os últimos momentos podem se perder.
- **Tabela na memória**: uma leitura do disco por chave, e a memória limita a quantidade de chaves.

## Perguntas de Entrevista

- O que quer dizer "gravado" sem `fsync`?
- Como o banco percebe uma escrita cortada no meio?
- Por que o arquivo cresce mesmo com as mesmas 100 chaves?
- O que muda ao escolher um projeto com líder ou sem líder?

## Referências

- [Alex Xu, "System Design Interview – An Insider's Guide, Volume 1" (ByteByteGo, 2020) — Capítulo 6, "Design A Key-value Store"](https://bytebytego.com)
- [DeCandia et al., "Dynamo: Amazon's Highly Available Key-value Store" (SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- [Documentação do Apache Cassandra](https://cassandra.apache.org/doc/latest/)
- [Wikipedia — Merkle tree](https://en.wikipedia.org/wiki/Merkle_tree)
