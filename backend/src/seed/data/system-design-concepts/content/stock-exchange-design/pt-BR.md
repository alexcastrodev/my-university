---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando uma Bolsa de Valores"
description: "Uma thread, em JavaScript, casou 3,4 milhões de ordens por segundo. Por que uma bolsa não divide o trabalho, como a ordem de chegada decide quem vende, e como refazer tudo a partir do log."
difficulty: Advanced
readingTime: 5
tags:
  - Baixa Latência
  - Controle de Concorrência
  - Sistemas Distribuídos
  - Tolerância a Falhas
  - Consenso
prerequisites:
  - Consensus and Coordination Services
  - Transactions, ACID, and Isolation Levels
related:
  - label: Consensus and Coordination Services
    slug: consensus-and-coordination-services
  - label: "Transactions, ACID, and Isolation Levels"
    slug: transactions-acid-and-isolation-levels
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
---

## Visão Geral

Escrevi um livro de ofertas em JavaScript e dei a ele 2 milhões de ordens. **Uma thread** processou **3,4 milhões por segundo**, com 1,5 milhão de negócios feitos. Uma bolsa com 1 bilhão de ordens por dia tem um pico de cerca de 200 mil por segundo.

Então a parte difícil não é a quantidade. É que a **ordem** decide quem ganha dinheiro, e todos podem pedir uma prova. Esta lição mostra o projeto que sai disso: uma fila, uma thread, um log.

O teste é em Node.js 24, só na memória, sem rede nem disco.

## O Livro

Para cada ação há duas listas: quem quer comprar e quem quer vender, cada um com um preço e uma quantidade.

A regra é **preço primeiro, depois tempo**. O vendedor mais barato vai antes. Com preços iguais, quem chegou primeiro.

```javascript
function buy(sellers, order) {
  const trades = [];
  while (order.quantity > 0 && sellers[0]?.price <= order.price) {
    const best = sellers[0];
    const quantity = Math.min(order.quantity, best.quantity);
    trades.push({ from: best.id, quantity, price: best.price });
    order.quantity -= quantity;
    best.quantity -= quantity;
    if (best.quantity === 0) sellers.shift();
  }
  return trades;
}
```

Ana e Bia vendem 10 cada, a 100. Caio quer 15:

| Quem chegou primeiro | Ana vende | Bia vende |
|---|---|---|
| Ana | **10** | 5 |
| Bia | 5 | **10** |

Trocar duas ordens mudou quem vendeu. É por isso que a ordem de chegada não pode depender da sorte entre threads.

No código acima, `sellers` já está ordenado. No teste de 3,4 milhões usei uma fila para cada preço, o que evita mover a lista inteira.

## O Projeto

```mermaid
flowchart LR
    G["Gateways: validam e conferem o saldo"] --> S["Sequenciador: dá um número a cada ordem"]
    S --> L[("Log em várias máquinas")]
    L --> M["Casamento: uma thread por ação"]
    M --> E["Negócios"]
    E --> C["Clientes, cotações, contabilidade"]
    L --> M2["Cópia, acompanhando"]
```

1. O **gateway** recusa ordens inválidas e reserva o dinheiro.
2. O **sequenciador** põe todas em uma fila só: ordem 1, 2, 3.
3. O **log** guarda a fila, copiada para outras máquinas, **antes** do casamento.
4. O **casamento** lê a fila e não tem outra entrada.

## Por Que uma Thread Só

Duas threads no mesmo livro precisariam de travas. Pegar e soltar travas, e mover dados entre processadores, custa mais que casar uma ordem, que leva menos de um microssegundo.

Para crescer, divida por **ação**: cada uma tem o seu livro, e uma não depende da outra.

## Tudo Pode Ser Refeito

Rodei as 2 milhões de ordens duas vezes. Os negócios foram **idênticos**, um por um. A mesma entrada, na mesma ordem, dá a mesma saída. Com isso:

- **Falha**: uma cópia lê o mesmo log e está pronta para assumir.
- **Reinício**: carregue o estado de ontem e repasse o log de hoje.
- **Auditoria**: mostre exatamente por que a Ana vendeu antes da Bia.

Para funcionar, o casamento não pode olhar o relógio, sortear números nem consultar outro serviço. Se precisa da hora, ela vem escrita na ordem.

## A Velocidade

Em um site comum, 50 ms é bom. Aqui, empresas pagam para ficar alguns microssegundos mais perto. Os cuidados são outros: tudo na memória, nenhuma alocação no meio do pregão, o processo preso a um processador, e mensagens binárias. E o que importa é o **pior** caso, e não a média.

É também por isso que as bolsas usam C++, Java sem coleta de lixo durante o pregão, ou hardware. O projeto é o mesmo.

## O Que Levar para o Seu Sistema

Você provavelmente não vai escrever uma bolsa. Mas "uma fila, uma thread, um log" serve para venda de ingressos, leilões e jogos: qualquer lugar em que muitos disputam a mesma coisa e a ordem importa.

## Trade-offs

- **Uma thread**: simples, previsível e rápida, e uma ação tem um limite.
- **Log antes de processar**: nada se perde, e cada ordem espera a cópia.
- **Tudo na memória**: muito rápido, e iniciar exige repassar o log.

## Perguntas de Entrevista

- Por que uma thread ganha de várias aqui?
- O que decide entre dois vendedores com o mesmo preço?
- O que o casamento não pode fazer, para ser repetível?
- Como uma cópia assume sem perder ordens?

## Referências

- [Alex Xu e Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Capítulo 13, "Stock Exchange"](https://bytebytego.com)
- Martin Fowler, ["The LMAX Architecture"](https://martinfowler.com/articles/lmax.html) — uma bolsa real construída em torno de um processador de lógica de negócio de thread única e event sourcing
- Martin Thompson, Dave Farley, Michael Barker, Patricia Gee, Andrew Stewart, ["Disruptor: High Performance Alternative to Bounded Queues for Exchanging Data Between Concurrent Threads"](https://lmax-exchange.github.io/disruptor/disruptor.html) (LMAX, 2011)
- [Aeron — Design Overview](https://github.com/real-logic/aeron/wiki/Design-Overview) — mensageria UDP/multicast confiável de baixa latência usada para replicar fluxos de eventos entre máquinas
