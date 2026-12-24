---
version: 1.1
updatedAt: 2026-12-24
title: "Circuit Breakers e Bulkheads"
description: "Uma dependência lenta deixou só 5% dos pedidos saudáveis respondidos a tempo. Um bulkhead ou um circuit breaker devolveu para 100%. Como cada um funciona, e a ordem no resilience4j que abre o disjuntor de um serviço saudável."
difficulty: Advanced
readingTime: 8
tags:
  - Resiliência
  - Sistemas Distribuídos
  - Tolerância a Falhas
  - Microsserviços
  - Confiabilidade
prerequisites:
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
  - label: "Reliability and Fault Tolerance: Faults vs. Failures"
    slug: reliability-and-fault-tolerance
related:
  - label: "Retries, Backoff, and Hedged Requests"
    slug: retries-backoff-and-hedged-requests
  - label: "Distributed Tracing and Observability"
    slug: distributed-tracing-and-observability
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
  - label: "The API Gateway"
    slug: api-gateway
---

## Visão Geral

Uma aplicação chama dois serviços, A e B, com as mesmas 20 threads. O A fica lento e leva 5 segundos. O B não tem problema nenhum. Mesmo assim, só **5%** dos pedidos para o B foram respondidos em até 1 segundo.

Isso é uma falha em cascata: as threads ficam esperando o A, e não sobra nenhuma para o B. Esta lição mede duas proteções. O **bulkhead** limita quanto o A pode ocupar. O **circuit breaker** (disjuntor) para de chamar o A quando ele está mal.

Rodei tudo com o resilience4j 2.3.0, por 8 segundos em cada cenário, com cerca de 50 pedidos por segundo para cada serviço.

## O Que Cada Proteção Faz

| Cenário | Pedidos ao B respondidos em 1 s | Metade do B levou até |
|---|---|---|
| Sem proteção, A leva 5 s | 5% | 4.602 ms |
| Só um timeout de 500 ms no A | 50% | 761 ms |
| Bulkhead: no máximo 5 chamadas ao A | 100% | 10 ms |
| Timeout e circuit breaker | 100% | 10 ms |

O timeout é necessário, mas sozinho não bastou: 50 chamadas por segundo esperando 500 ms ocupam 25 threads, e havia 20. Essa é a conta a fazer: **chamadas por segundo × tempo de cada uma = threads ocupadas**.

Com o disjuntor, só 38 de cerca de 400 chamadas chegaram ao A. Isso também ajuda o A, que pode se recuperar sem receber a carga toda.

## O Circuit Breaker

```mermaid
stateDiagram-v2
    state "Fechado" as Closed
    state "Aberto" as Open
    state "Meio aberto" as HalfOpen
    [*] --> Closed
    Closed --> Open: muitas falhas
    Open --> HalfOpen: acaba a espera
    HalfOpen --> Closed: testes passam
    HalfOpen --> Open: testes falham
```

- **Fechado**: as chamadas passam, e ele conta as falhas.
- **Aberto**: recusa na hora, sem chamar.
- **Meio aberto**: deixa passar algumas chamadas de teste, para ver se o serviço voltou.

No meu teste, 10 falhas abriram o disjuntor. O serviço voltou logo depois, mas as chamadas continuaram recusadas até acabarem os 2 segundos de espera. Então 3 chamadas boas o fecharam.

## O Bulkhead

É um limite de chamadas simultâneas para cada dependência. O nome vem das paredes que dividem o casco de um navio: água em uma parte não afunda o resto.

Para escolher o número, use a mesma conta: 50 chamadas por segundo × 0,05 s = 2,5. Um limite de 5 deixa folga.

## No resilience4j

```java
var breaker = CircuitBreaker.of("prices", CircuitBreakerConfig.custom()
    .slidingWindowSize(20)
    .minimumNumberOfCalls(10)
    .failureRateThreshold(50)
    .slowCallDurationThreshold(Duration.ofMillis(400))
    .slowCallRateThreshold(50)
    .waitDurationInOpenState(Duration.ofSeconds(2))
    .permittedNumberOfCallsInHalfOpenState(3)
    .build());

var bulkhead = Bulkhead.of("prices", BulkheadConfig.custom()
    .maxConcurrentCalls(5)
    .maxWaitDuration(Duration.ZERO)
    .build());

Supplier<String> price = Decorators.ofSupplier(remote)
    .withCircuitBreaker(breaker)
    .withBulkhead(bulkhead)
    .withFallback(
        List.of(CallNotPermittedException.class, BulkheadFullException.class),
        e -> lastKnownPrice())
    .decorate();
```

**Cuidado com a ordem.** Em `Decorators`, o último adicionado fica por fora. Se o bulkhead fica dentro do disjuntor, cada recusa do bulkhead conta como falha do serviço. Mandei 60 chamadas para um serviço que estava **saudável**:

| Ordem | Resultado |
|---|---|
| `withBulkhead` e depois `withCircuitBreaker` | o disjuntor **abriu**, sem nenhum erro no serviço |
| `withCircuitBreaker` e depois `withBulkhead` | o disjuntor continuou fechado |

Com novas tentativas também há diferença. Com o retry por fora do disjuntor, ele abriu depois de 10 chamadas reais. Com o retry por dentro, só depois de 30.

## Padrões Que Surpreendem

| Configuração | Padrão |
|---|---|
| Mínimo de chamadas antes de decidir | 100 |
| Tempo para uma chamada ser considerada lenta | 60 s |
| Tempo aberto | 60 s |

Com o mínimo de 100, um serviço com pouco tráfego pode falhar por muito tempo sem abrir nada. No meu teste, com mínimo de 10, houve 9 falhas em 9 chamadas e ele continuava fechado.

## Trade-offs

- **Um disjuntor aberto ainda é um erro para o usuário.** Decida o que mostrar: um valor antigo com aviso, ou uma mensagem clara. Um preço antigo mostrado como atual pode ser pior que um erro.
- **Bulkheads deixam capacidade parada**, porque cada dependência tem a sua parte.
- **Um disjuntor para cada dependência**, nunca um para todas.
- **Conte só erros do serviço.** Um `404` ou um dado inválido não é falha da dependência: use `ignoreExceptions` ou `recordExceptions`.

## Perguntas de Entrevista

- Como um serviço A lento para os pedidos ao B, que está saudável?
- Por que um timeout de 500 ms não bastou com 20 threads e 50 chamadas por segundo?
- O que pode acontecer se o bulkhead fica dentro do circuit breaker?
- Como um disjuntor aberto ajuda o serviço que falhou?

## Referências

- [Release It! Second Edition: Design and Deploy Production-Ready Software](https://pragprog.com/titles/mnee2/release-it-second-edition/) — Michael Nygard, Pragmatic Bookshelf, 2018
- [CircuitBreaker](https://martinfowler.com/bliki/CircuitBreaker.html) — Martin Fowler
- [resilience4j: CircuitBreaker](https://resilience4j.readme.io/docs/circuitbreaker) — documentação do resilience4j
- [Netflix/Hystrix](https://github.com/Netflix/Hystrix) — Netflix (arquivado; em modo de manutenção desde 2018)
