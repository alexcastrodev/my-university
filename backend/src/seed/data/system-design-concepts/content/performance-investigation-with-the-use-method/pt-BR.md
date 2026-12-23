---
version: 1.0
updatedAt: 2026-12-23
title: "Investigar desempenho com o método USE"
description: "CPU em 64% no painel, e a aplicação freada em 59 de 151 períodos. Uma lista por recurso, com utilização, saturação e erros, para achar o gargalo sem adivinhar."
difficulty: Intermediate
readingTime: 9
tags:
  - Desempenho
  - Observabilidade
  - Capacidade
  - Diagnóstico
prerequisites: []
related:
  - label: "Queueing Theory for Backend Developers"
    slug: queueing-theory-for-backend-developers
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
  - label: "Distributed Tracing and Observability"
    slug: distributed-tracing-and-observability
---

## Visão Geral

"O sistema está lento." Alguém abre o painel que conhece melhor, vê um número que parece alto, e muda alguma coisa. Se não ajudou, muda outra. É o método mais comum, e tem nome: adivinhar.

O **método USE**, de Brendan Gregg, troca o palpite por uma lista. Para **cada recurso** do sistema, faça três perguntas:

- **Utilização**: por quanto tempo ele esteve ocupado?
- **Saturação**: há trabalho **esperando** por ele?
- **Erros**: algo falhou?

A vantagem não é achar tudo. É saber o que você **ainda não olhou**.

## Por Que a Utilização Não Basta

Quase todo painel mostra só a primeira. Fiz um programa que recebe uma rajada de trabalho a cada 250 ms: 8 threads, 20 ms de CPU cada. A média é menos de 1 CPU. Rodei com três limites:

| Limite de CPU | Utilização média | Rajada típica | Pior rajada | Períodos em que foi freado |
|---|---|---|---|---|
| 1 | **64%** | **72 ms** | **120 ms** | **59 de 151** |
| 2 | 32% | 25 ms | 42 ms | 1 de 138 |
| 4 | 16% | 20 ms | 29 ms | 0 de 129 |

Com 64% no painel, qualquer um diria que há folga. E cada rajada levou mais de 3 vezes o que poderia. O limite de um contêiner é contado a cada 100 ms: a rajada gasta tudo nos primeiros, e o processo fica **parado** até o próximo período.

A utilização é uma média, e esconde o instante. A **saturação** mostrou o problema na primeira olhada.

## A Lista

Para uma aplicação web comum:

| Recurso | Utilização | Saturação | Erros |
|---|---|---|---|
| CPU | % do limite | períodos freados, `cpu.pressure` | |
| memória | % do limite | swap, GC frequente, `memory.pressure` | OOM kill |
| disco | % ocupado | operações na fila, `io.pressure` | erros de I/O |
| rede | bytes contra o máximo | retransmissões, descartes | erros da interface |
| **pool de threads** | threads ocupadas | tarefas na fila | tarefas recusadas |
| **pool de conexões** | conexões em uso | threads **esperando** uma conexão | timeout ao pedir uma |
| **banco** | conexões, CPU | sessões esperando um lock | deadlocks, consultas canceladas |

Os três últimos são os mais esquecidos, e os mais frequentes. Um pool de 10 conexões é um recurso igual a um disco: com 10 em uso e 40 esperando, ele é o gargalo, e a CPU está em 5%.

Preencha a tabela para o **seu** sistema em um dia calmo, com o comando ou o gráfico de cada célula. As células para as quais você não tem resposta são as métricas que faltam.

## Onde Ler no Linux

```bash
cat /sys/fs/cgroup/cpu.stat        # nr_periods, nr_throttled
cat /sys/fs/cgroup/cpu.pressure    # some avg10=11.64 avg60=3.29
cat /sys/fs/cgroup/memory.events   # high, max, oom_kill
```

Os arquivos `pressure` são os mais diretos: `some avg10=11.64` diz que, nos últimos 10 segundos, em 11,64% do tempo havia alguém querendo CPU e não conseguindo. É a saturação, já calculada pelo kernel. No teste com 2 e 4 CPUs, ficou praticamente em zero.

Em Java, os pools mostram o mesmo: `hikaricp.connections.pending` e `executor.queued` no Micrometer. Veja `connection-pool-sizing-with-hikaricp` e `jvm-cpu-limits-in-containers`.

## USE e RED

Respondem perguntas diferentes:

- **RED**, por serviço: requisições (*rate*), erros, duração. Diz **que** há um problema, e quem o sente.
- **USE**, por recurso: diz **onde** ele está.

Um bom alerta vem do RED, porque usuários não sentem CPU. A investigação segue com o USE. E entre os dois, um trace diz qual parte do caminho gastou o tempo.

## Um Roteiro

1. **Confirme com um número.** "Lento" desde quando, em qual endpoint, em qual percentil? Veja `describing-performance-latency-and-percentiles`.
2. **Algo mudou?** Deploy, configuração, tráfego, volume de dados. Na maior parte das vezes a resposta está aqui.
3. **Percorra a lista**, começando por saturação e erros, que são rápidos de descartar.
4. **Uma hipótese por vez.** Diga o que espera ver antes de mudar. Se não viu, desfaça.
5. **Olhe de novo a lista inteira.** Resolver um gargalo revela o próximo. Um pool de conexões maior pode só levar a fila para dentro do banco.

## Trade-offs

- **Não acha tudo.** Um algoritmo ruim, ou 300 consultas pequenas em sequência, usam pouco de cada recurso e esperam muito. Para esses, use um trace e um profiler.
- **Utilização alta nem sempre é ruim.** Um job em lote com 100% de CPU está aproveitando bem o que você pagou. O problema é ter alguém esperando.
- **Para latência, deixe folga.** Em uma fila, a espera cresce muito rápido acima de 70 ou 80%. Veja `queueing-theory-for-backend-developers`.
- **Use intervalos pequenos.** Uma média de 1 minuto esconde uma rajada de 5 segundos, como no teste.
- **Mais máquina às vezes é a resposta certa.** Uma CPU a mais custa pouco perto de uma semana de investigação. Mas primeiro saiba **qual** recurso falta: acrescentar CPU não ajuda um pool de conexões cheio.

## Perguntas de Entrevista

- Um serviço está com CPU em 60% e latência alta. O que você olharia?
- Qual é a diferença entre utilização e saturação? Dê um exemplo com um pool de conexões.
- Por que um contêiner com limite de 1 CPU pode ser freado com a média abaixo de 100%?
- Quando você usaria RED, e quando USE?
- Você dobrou o pool de conexões e a latência piorou. O que pode ter acontecido?

## Referências

- [Gregg, "The USE Method"](https://www.brendangregg.com/usemethod.html)
- [Linux kernel: PSI, Pressure Stall Information](https://docs.kernel.org/accounting/psi.html)
- [Linux kernel: Control Group v2](https://docs.kernel.org/admin-guide/cgroup-v2.html)
