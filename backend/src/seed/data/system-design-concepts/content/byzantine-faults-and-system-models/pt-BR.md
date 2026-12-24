---
version: 1.1
updatedAt: 2026-12-24
title: "Falhas Bizantinas e Modelos de Sistema"
description: "Dois números trocados em uma mensagem passaram na conferência do TCP, e o CRC32 pegou. Quando um computador mente em vez de parar, quantos são precisos para descobrir, e por que você provavelmente não precisa disso."
difficulty: Advanced
readingTime: 5
tags:
  - Sistemas Distribuídos
  - Tolerância a Falhas
  - Consenso
  - Métodos Formais
prerequisites:
  - The Trouble with Distributed Systems
related:
  - label: "The Trouble with Distributed Systems"
    slug: distributed-systems-partial-failures
  - label: "Consensus and Coordination Services"
    slug: consensus-and-coordination-services
  - label: "CAP Theorem"
    slug: cap-theorem
---

## Visão Geral

Esta mensagem saiu de um computador e chegou alterada ao outro:

| | Texto |
|---|---|
| Enviada | `valor de A: 10; valor de B: 99` |
| Recebida | `valor de A: 99; valor de B: 10` |

Calculei a soma de verificação que o TCP usa: **a mesma** nas duas. Ele soma pedaços de 16 bits, e uma soma não muda com a ordem. O CRC32 deu números diferentes, e teria pegado.

A maioria dos sistemas supõe que um computador funciona ou para. Este não fez nem um nem outro: deu uma resposta errada com cara de certa. Isso é uma **falha bizantina**.

## Decida o Que Pode Dar Errado

Todo algoritmo funciona sob certas suposições. Esse é o **modelo de sistema**, e tem duas partes.

**Como os nós falham:**

| Modelo | O que acontece | Nós para tolerar 1 falha |
|---|---|---|
| Para e não volta | desligado para sempre | |
| Para e volta | perde a memória, mantém o disco | **3** |
| Bizantino | qualquer coisa, inclusive mentir | **4** |

**Como o tempo se comporta:** em uma rede real, uma mensagem *quase sempre* chega rápido, e às vezes demora muito. Bons algoritmos usam o tempo só para **avançar**. Se um atraso acontece, eles param um pouco, e nunca dão uma resposta errada.

Raft, PostgreSQL, Kafka e etcd usam "para e volta" com uma rede que às vezes atrasa.

## Por Que 4 e Não 3

Um general dá uma ordem: atacar ou recuar. Os outros contam entre si o que ouviram, e seguem a maioria. Um deles é traidor. Simulei 20 mil vezes:

| Generais | Um leal desobedeceu a um chefe leal |
|---|---|
| 3 | **16,4%** |
| 4 | **0%** |

```mermaid
flowchart LR
    C["Chefe leal: atacar"] --> A["Leal"]
    C --> T["Traidor"]
    T -->|"ele me disse para recuar"| A
```

Com 3, o leal ouve "atacar" de um e "recuar" do outro, e não tem como saber quem mente. Com 4, há uma terceira opinião.

A regra: para tolerar `f` mentirosos, `3f + 1` nós. Para os que só param, bastam `2f + 1`.

## Você Provavelmente Não Precisa Disso

Dentro de uma empresa, os servidores são seus. Se um mente, em geral foi um erro de programação, e aí **todos** têm o mesmo erro e mentem juntos. Ter 4 cópias não ajuda.

Algoritmos bizantinos fazem sentido quando os participantes não confiam uns nos outros: blockchains públicas, ou várias empresas mantendo o mesmo registro. Aviões usam ideias parecidas, com computadores de projetos diferentes.

## Do Que Você Precisa

Pequenas proteções contra mentiras por acidente, que custam pouco:

- **Sua própria conferência nos dados.** Guarde o SHA-256 de um arquivo, e confira ao ler. O PostgreSQL 18 já vem com `data_checksums` ligado.
- **TLS em toda conexão.** Além do segredo, ele detecta qualquer alteração no caminho.
- **Valide o que chega**, mesmo do seu próprio serviço. Uma quantidade negativa não deve passar.
- **Não confie no relógio** do usuário, nem no preço que vem do navegador.
- **Compare de vez em quando**: a soma dos saldos com a soma das transações. Acha o que nenhuma outra conferência achou.

E **pare na dúvida**: um programa que encontra um estado impossível deve parar. Parar é uma falha com que os outros sabem lidar.

## Como Testar

Ler o código não acha esses casos. Há três caminhos: descrever o algoritmo em TLA+ e deixar o computador tentar todas as ordens, simular falhas de rede e disco com uma semente fixa, como faz o FoundationDB, ou atacar o sistema real, como faz o Jepsen.

Se você usa um banco pronto, veja se há um relatório do Jepsen sobre ele.

## Trade-offs

- **Supor que os nós só param**: mais simples, mais rápido e certo para quase todos.
- **Tolerar mentiras**: mais nós e muito mais mensagens.
- **Somas de verificação**: custam pouco processamento, e acham o acidente, não o atacante. Contra um atacante, use uma assinatura.

## Perguntas de Entrevista

- Por que a conferência do TCP não percebeu a troca?
- Por que 3 generais não resolvem com um traidor?
- Por que 4 cópias do mesmo programa não protegem de um erro nele?
- Que proteções de baixo custo você usaria em qualquer sistema?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 9, "The Trouble with Distributed Systems", sections "Knowledge, Truth, and Lies", "System Model and Reality", and "Formal Methods and Randomized Testing"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Leslie Lamport, Robert Shostak, and Marshall Pease — "The Byzantine Generals Problem" (ACM TOPLAS 1982)](https://dl.acm.org/doi/10.1145/357172.357176)
- [Miguel Castro and Barbara Liskov — "Practical Byzantine Fault Tolerance" (OSDI 1999)](https://www.usenix.org/conference/osdi-99/practical-byzantine-fault-tolerance)
- [Leslie Lamport — "My TLA+ Home Page"](https://lamport.azurewebsites.net/tla/tla.html)
- [Jepsen — Distributed Systems Safety Research](https://jepsen.io/)
- [FoundationDB — "Simulation and Testing"](https://apple.github.io/foundationdb/testing.html)
- [TigerBeetle — "Simulation Testing for Liveness"](https://tigerbeetle.com/blog/2023-07-06-simulation-testing-for-liveness/)
