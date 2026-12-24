---
version: 1.1
updatedAt: 2026-12-24
title: "Árvores de Merkle: Árvores de Hash para Verificação Eficiente e Anti-Entropia"
description: "Duas cópias de 1 milhão de itens diferem em um. Encontrá-lo levou 41 comparações, cerca de 1 KB. Como funciona a árvore de hashes, como provar que um item pertence a ela, e a prova forjada que uma versão descuidada aceita."
difficulty: Intermediate
readingTime: 5
tags:
  - Integridade de Dados
  - Criptografia
  - Sistemas Distribuídos
  - Replicação
  - Blockchain
  - Provas de Conhecimento Zero
  - Criptografia Pós-Quântica
prerequisites:
  - Funções de hash criptográficas (SHA-256 ou similar, em nível conceitual)
  - Travessia básica de árvore binária
  - Notação Big-O
related:
  - label: "Designing a Distributed Key-Value Store"
    slug: key-value-store-design
  - label: "Multi-Leader and Leaderless Replication"
    slug: multi-leader-and-leaderless-replication
  - label: Consistent Hashing
    slug: consistent-hashing
  - label: "Cassandra Maintenance: Repair, Node Operations, and Backup"
    slug: cassandra-maintenance-repair-node-operations-backup
    feature: database
  - label: "Cassandra Consistency Levels: Tunable Consistency, Quorums, and Coordinator Nodes"
    slug: cassandra-consistency-levels
    feature: database
  - Internals do Git e armazenamento endereçado por conteúdo
  - Integridade de transações em blockchain
---

## Visão Geral

Dois servidores têm 1 milhão de itens cada, e **um** é diferente. Mandar a lista de todos os hashes para comparar levaria 32 MB. Com uma árvore de Merkle, encontrei o item com **41 comparações**, cerca de 1,3 KB.

Ela é uma árvore de hashes. Git, blockchains, certificados HTTPS e o reparo do Cassandra usam a ideia.

Fiz os testes com o Node.js 24 e SHA-256.

## Como É Construída

1. Calcule o hash de cada item: são as folhas.
2. Junte de dois em dois, e calcule o hash de cada par.
3. Repita até sobrar só um: a **raiz**.

Qualquer mudança em um item muda a raiz. Então, se duas raízes são iguais, todos os dados são iguais: uma comparação de 32 bytes basta.

## Encontrar a Diferença

Se as raízes são diferentes, desça só por onde os hashes não batem:

```viz
type: tree
insert root h(h01+h23) | Ambas as réplicas já têm uma árvore completa; a sessão de reparo começa trocando apenas o hash raiz.
insert h01 h(hA+hB) parent=root side=left
insert h23 h(hC+hD) parent=root side=right
insert hA h(A) parent=h01 side=left
insert hB h(B) parent=h01 side=right
insert hC h(C') parent=h23 side=left | A Réplica B armazena um valor diferente sob a chave "C" -- seu hash de folha discorda do da Réplica A.
insert hD h(D) parent=h23 side=right
recolor root red | Os hashes raiz discordam entre A e B -- algo sob esta árvore está fora de sincronia, mas ainda não sabemos qual parte.
mark h01 | Compare h01 em seguida: ambas as réplicas reportam o mesmo hash.
recolor h23 red | h23 discorda -- desça apenas aqui. A subárvore inteira A/B sob h01 nunca é sequer lida do disco.
mark hC | Compare hC: divergência encontrada.
mark hD | Compare hD: coincide -- a chave "D" não precisa de nada.
recolor hC red | Confirmado: a chave "C" é a folha divergente. Só seu valor cruza a rede.
```

| Itens diferentes, em 1 milhão | Hashes comparados | Dados |
|---|---|---|
| 1 | 41 | 1,3 KB |
| 10 | 347 | 10,8 KB |
| 1.000 | 20.225 | 632 KB |
| Sem a árvore | 1.048.576 | 32 MB |

O Cassandra usa isso para reparar cópias que perderam escritas. Lá, cada folha cobre uma **faixa** de linhas, e não uma. Com uma linha diferente, a faixa inteira viaja. Construir a árvore também exige ler todos os dados, então o reparo pesa no servidor.

## Provar Que um Item Está Lá

Você tem só a raiz, e confia nela. Alguém entrega um item e diz que ele está na árvore. Não precisa mandar o resto: os vizinhos do caminho bastam.

```mermaid
flowchart TB
    R["raiz: você já tem"]
    R --- X["recalcule"]
    R --- Y["recebido: vizinho"]
    X --- A["recebido: vizinho"]
    X --- B["hash do seu item"]
```

Recalcule para cima. Se chegar à mesma raiz, o item está lá. Para 1 milhão de itens, a prova tem 20 hashes: **640 bytes**.

É assim que um celular confere uma transação de blockchain sem baixar tudo, e que seu navegador pode conferir se um certificado foi publicado (*Certificate Transparency*).

## O Erro Que Aceita uma Prova Forjada

Se folhas e nós usam a mesma conta, um nó do meio pode ser apresentado **como se fosse um item**. Fiz essa falsificação com a versão simples, e ela foi aceita. O item nunca existiu.

A solução é uma marca diferente para cada tipo:

```javascript
import { createHash } from 'node:crypto';

const hash = (...parts) =>
  createHash('sha256').update(Buffer.concat(parts)).digest();

const leaf = (value) => hash(Buffer.from([0]), Buffer.from(value));
const node = (left, right) => hash(Buffer.from([1]), left, right);
```

Com ela, a mesma falsificação foi recusada.

Existe uma segunda armadilha: um número ímpar de itens. Muitas versões repetem o último para completar o par. Então `a, b, c` e `a, b, c, c` têm **a mesma raiz**. Confirmei no teste, e o Bitcoin já teve uma falha por isso (CVE-2012-2459). Suba o nó sozinho sem repeti-lo.

Em produção, use uma biblioteca pronta que siga a RFC 9162.

## Quando Não Usar

- **Para saber se um arquivo mudou**, um hash basta.
- **Se você tem a lista de mudanças**, use-a: é mais barato que comparar.
- **Se os dados mudam o tempo todo**, as duas árvores nunca são do mesmo momento.

## Trade-offs

- **Pouquíssima rede** para comparar, e muita leitura para construir.
- **Cada mudança** recalcula só o caminho até a raiz: 20 hashes em 1 milhão.
- **Prova que o dado não mudou**, e não diz se ele estava certo.

## Perguntas de Entrevista

- Como encontrar um item diferente em 1 milhão com 41 comparações?
- O que alguém precisa mandar para provar que um item está na árvore?
- Por que folhas e nós devem ser calculados de formas diferentes?
- O que acontece se você repete o último item quando o número é ímpar?

## Referências

- [Ralph C. Merkle, "Protocols for Public Key Cryptosystems" (IEEE Symposium on Security and Privacy, 1980) — a construção original da árvore de hash](https://www.ralphmerkle.com/papers/Protocols.pdf)
- [Laurie, Langley, Kasper, RFC 6962 — "Certificate Transparency"](https://www.rfc-editor.org/rfc/rfc6962)
- [Crosby & Wallach, "Efficient Data Structures for Tamper-Evident Logging" (USENIX Security 2009)](https://www.usenix.org/legacy/event/sec09/tech/full_papers/crosby.pdf)
- [DeCandia et al., "Dynamo: Amazon's Highly Available Key-value Store" (SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- [Satoshi Nakamoto, "Bitcoin: A Peer-to-Peer Electronic Cash System" (2008)](https://bitcoin.org/bitcoin.pdf)
- [Pro Git — "Git Internals: Git Objects"](https://git-scm.com/book/en/v2/Git-Internals-Git-Objects)
- [IPFS Docs — "Merkle DAGs"](https://docs.ipfs.tech/concepts/merkle-dag/)
- [Martin Kleppmann, "Designing Data-Intensive Applications" (O'Reilly, 2017) — Ch. 5, anti-entropia e read repair](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781491903063/)
- [Alex Petrov, "Database Internals" (O'Reilly, 2019) — Árvores de Merkle para sincronização de réplicas](https://www.oreilly.com/library/view/database-internals/9781492040330/)
- [Andreas M. Antonopoulos, "Mastering Bitcoin" (edição online gratuita) — Cap. 9, árvores de Merkle](https://github.com/bitcoinbook/bitcoinbook)
- [Gavin Wood, "Ethereum: A Secure Decentralised Generalised Transaction Ledger" (Yellow Paper) — Apêndice D, o Merkle-Patricia trie](https://ethereum.github.io/yellowpaper/paper.pdf)
- [Ethereum.org Docs — "Merkle Patricia Trie"](https://ethereum.org/en/developers/docs/data-structures-and-encoding/patricia-merkle-trie/)
- [Huelsing, Butin, Gazdag, Rijneveld, Mohaisen, RFC 8391 — "XMSS: eXtended Merkle Signature Scheme"](https://www.rfc-editor.org/rfc/rfc8391)
- [McGrew, Curcio, Fluhrer, RFC 8554 — "Leighton-Micali Hash-Based Signatures" (LMS)](https://www.rfc-editor.org/rfc/rfc8554)
- [Ethereum.org Docs — "ZK-Rollups"](https://ethereum.org/en/developers/docs/scaling/zk-rollups/)
- [Wikipedia — Merkle tree](https://en.wikipedia.org/wiki/Merkle_tree)
