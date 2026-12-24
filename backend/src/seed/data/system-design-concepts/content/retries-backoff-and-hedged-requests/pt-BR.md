---
version: 1.1
updatedAt: 2026-12-24
title: "Retries, Backoff, e Hedged Requests"
description: "Em uma simulação com 1.000 clientes que falharam juntos, esperar um segundo fixo nunca deixou o servidor se recuperar, e a espera sorteada terminou em 30 s. Como tentar de novo sem piorar, e como um segundo pedido corta os mais lentos."
difficulty: Advanced
readingTime: 8
tags:
  - Resiliência
  - Sistemas Distribuídos
  - Tolerância a Falhas
  - Desempenho
  - Confiabilidade
prerequisites:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
related:
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Idempotency in Distributed Systems"
    slug: idempotency
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
  - label: "Reliability and Fault Tolerance: Faults vs. Failures"
    slug: reliability-and-fault-tolerance
---

## Visão Geral

Um servidor cai por 5 segundos, e 1.000 clientes falham juntos. Se cada um tenta de novo depois de exatamente 1 segundo, todos voltam juntos, e o servidor não consegue se recuperar. Se cada um espera um tempo sorteado, todos são atendidos em 30 segundos.

Tentar de novo é necessário, porque pequenas falhas sempre acontecem. Esta lição mostra como fazer isso sem transformar uma falha pequena em uma grande. Os números vêm de simulações que rodei.

## Esperar um Tempo Sorteado

O servidor da simulação atende 100 pedidos por segundo, e recusar um pedido custa 5% de atender um.

| Espera entre as tentativas | Maior pico em 100 ms | Pedidos enviados | Todos atendidos em |
|---|---|---|---|
| Sempre 1 s | 1.000 | mais de 1 milhão | nunca |
| Dobra a cada vez | 1.000 | mais de 100 mil | nunca |
| Dobra, metade sorteada (*equal jitter*) | 75 | 7.488 | 40,2 s |
| Dobra, toda sorteada (*full jitter*) | 34 | 7.730 | 30,2 s |

Dobrar a espera não resolve sozinho: todos dobram juntos. O que separa os clientes é a parte sorteada, chamada de *jitter*.

Se recusar fosse de graça, a espera fixa terminaria em 104 s e a que só dobra em 1.965 s. Ainda é muito pior.

```java
static <T> T retry(int maxAttempts, Callable<T> call) throws Exception {
  long base = 100, cap = 20_000;
  for (int attempt = 0; ; attempt++) {
    try {
      return call.call();
    } catch (IOException e) {
      if (attempt + 1 == maxAttempts) throw e;
      long limit = Math.min(cap, base * (1L << attempt));
      Thread.sleep(ThreadLocalRandom.current().nextLong(limit + 1));
    }
  }
}
```

Três detalhes deste código importam: ele tem um máximo de tentativas, uma espera máxima, e só repete um erro que pode passar sozinho.

## Quando Não Tentar de Novo

| Resposta | Tentar de novo? |
|---|---|
| Conexão recusada, timeout, `503` | sim |
| `429` | sim, depois do tempo em `Retry-After` |
| `400`, `401`, `404`, `422` | não: a resposta vai ser a mesma |
| Timeout em um pagamento | só com uma chave de idempotência |

Um timeout não diz que a operação falhou. Ela pode ter funcionado, e só a resposta se perdeu. Veja [Idempotência em Sistemas Distribuídos](idempotency).

## Só Uma Camada Deve Repetir

Se três serviços em cadeia tentam 3 vezes cada, um pedido do usuário vira 3 × 3 × 3 = **27** pedidos no último. Com 4 tentativas, 64. Escolha uma camada, normalmente a mais próxima do usuário.

Mais dois limites ajudam:

- **Um prazo total.** Se o usuário espera 2 segundos, não comece uma tentativa depois disso.
- **Um orçamento.** Por exemplo, as repetições podem ser no máximo 10% dos pedidos. Quando o serviço caiu de verdade, o orçamento acaba e as repetições param.

## Hedged Requests

Esta técnica não é para erros. É para pedidos que estão demorando demais. Se a resposta não chega no tempo de costume, mande o mesmo pedido para outra réplica e use a primeira resposta.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant A as Réplica A
    participant B as Réplica B
    C->>A: pedido
    Note over C: 95% das respostas<br/>já teriam chegado
    C->>B: mesmo pedido
    B-->>C: resposta
    C->>A: cancela
```

Simulei uma página que faz 100 chamadas e precisa de todas. Em cada chamada, 1% são muito lentas.

| | Metade das páginas levou até | 99% levaram até |
|---|---|---|
| Sem segundo pedido | 696 ms | 2.829 ms |
| Com segundo pedido depois de 21 ms | 30 ms | 513 ms |

Isso custou 4,9% de pedidos a mais. No artigo "The Tail at Scale", o Google relata o mesmo efeito em um sistema real: de 1.800 ms para 74 ms, com 2% de pedidos a mais.

Funciona quando uma réplica está lenta por acaso. Se todas estão sobrecarregadas, o segundo pedido só aumenta a carga. E serve só para operações que podem rodar duas vezes.

## Trade-offs

- **Mais tentativas escondem falhas pequenas e pioram as grandes.** Use poucas, 3 ou 4.
- **O full jitter espalha melhor**, mas um cliente pode receber uma espera muito curta.
- **Retry e circuit breaker se completam**: o retry cuida de uma falha rápida, e o [circuit breaker](circuit-breakers-and-bulkheads) para quando ela não é rápida.

## Perguntas de Entrevista

- Por que dobrar a espera, sem uma parte sorteada, não resolve o problema?
- Três camadas tentam 3 vezes cada. Quantos pedidos chegam à última?
- Por que uma nova tentativa depois de um timeout pode cobrar o cliente duas vezes?
- Quando um hedged request piora a situação?

## Referências

- [AWS Builders' Library — Marc Brooker, "Timeouts, retries, and backoff with jitter"](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
- [AWS Architecture Blog — Marc Brooker, "Exponential Backoff and Jitter"](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/)
- [Jeffrey Dean e Luiz André Barroso — "The Tail at Scale", Communications of the ACM 56(2), 2013](https://www.barroso.org/publications/TheTailAtScale.pdf)
- [Google SRE Book — Chapter 22: Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/)
