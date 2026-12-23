---
version: 1.0
updatedAt: 2026-12-23
title: "Teoria das filas para quem faz backend"
description: "A lei de Little, a curva de utilização e o custo da variabilidade, com números simulados: por que 95% da capacidade é 10 vezes mais lento que 50%, por que uma fila única ganha de quatro, e como um teste de carga pode esconder uma pausa de 2 segundos."
difficulty: Intermediate
readingTime: 8
tags:
  - Desempenho
  - Capacidade
  - Sistemas Distribuídos
prerequisites:
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
related:
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
  - label: "Back-of-the-Envelope Capacity Estimation"
    slug: back-of-envelope-capacity-estimation
  - label: "Metastable Failures and Load Shedding"
    slug: metastable-failures-and-load-shedding
---

## Visão Geral

Por que um serviço que usa 90% da capacidade responde 5 vezes mais devagar do que quando estava em 50%, se o código é o mesmo? Por causa da fila. Três ideias da teoria das filas respondem a maior parte das perguntas de capacidade de um backend: a **lei de Little**, a **curva de utilização** e o **efeito da variabilidade**. Nenhuma pede mais que uma multiplicação.

## A Lei de Little

> itens no sistema = taxa de chegada × tempo que cada um fica

Em 1961, John Little provou que isso vale sem depender da distribuição das chegadas nem do tempo de serviço. Só é preciso que o sistema esteja estável: o que entra, sai.

Três usos do dia a dia:

- **Pool de conexões.** 200 consultas por segundo, 15 ms cada: 200 × 0,015 = 3 conexões ocupadas em média. Um pool de 100 não ajuda.
- **Threads.** 500 requisições por segundo que levam 200 ms ocupam 100 threads. Se a dependência passar a 2 s, viram 1.000.
- **Atraso de uma fila.** 6.000 mensagens esperando, consumidas a 100 por segundo: a nova espera 60 segundos.

## A Curva de Utilização

Um servidor, 10 ms de trabalho por requisição, chegadas aleatórias. Simulado com 400 mil requisições:

| Utilização | Média | p99 |
|---|---|---|
| 50% | 20 ms | 92 ms |
| 70% | 33 ms | 154 ms |
| 80% | 49 ms | 225 ms |
| 90% | 103 ms | 493 ms |
| 95% | 207 ms | 954 ms |

A fórmula mais simples, para este caso, é `tempo de serviço / (1 - utilização)`. De 50% para 80%, fica 2,5 vezes mais lento. De 90% para 95%, só 5 pontos, **dobra**.

É por isso que o autoscaling é configurado em 60% ou 70% e não em 95%. O resto não é desperdício: é o que mantém o tempo de resposta.

## A Variabilidade Custa Tanto Quanto a Carga

Os mesmos 80% de utilização e a mesma média de 10 ms por requisição, mudando só a distribuição:

| Tempo de serviço | Média | p99 |
|---|---|---|
| sempre 10 ms | 30 ms | 113 ms |
| aleatório (exponencial) | 49 ms | 225 ms |
| 90% levam 2 ms e 10% levam 82 ms | **146 ms** | **737 ms** |

Na última linha, as requisições rápidas esperam atrás das lentas. É o efeito de um relatório na mesma fila das consultas rápidas. Separar o trabalho lento em um pool próprio costuma render mais do que otimizá-lo.

## Uma Fila ou Várias

Quatro servidores a 80%, com a mesma carga total:

| Organização | Média | p99 |
|---|---|---|
| uma fila para cada servidor | 52 ms | 254 ms |
| **uma só fila para os quatro** | **17 ms** | **67 ms** |

Com filas separadas, um servidor pode estar parado enquanto há gente esperando em outra. É por isso que um banco usa fila única, e que um balanceador que escolhe o servidor **menos ocupado** ganha de um simples rodízio. Também é por isso que um pool de 20 conexões é melhor que 4 de 5.

A exceção é a seção anterior: junte o que é parecido, e separe o que tem duração muito diferente.

## Omissão Coordenada: o Teste de Carga Que Mente

Um serviço responde em 1 ms, e para completamente por 2 segundos no meio de um teste de 100 segundos, a 100 requisições por segundo.

| Como o teste envia | p99 | p99,9 | Máximo |
|---|---|---|---|
| espera a resposta antes de enviar a próxima | 1 ms | 1 ms | 1.991 ms |
| envia no horário previsto, aconteça o que acontecer | **1.011 ms** | **1.911 ms** | 2.001 ms |

Na primeira forma, o teste parou junto com o serviço e mediu a pausa uma única vez. Na segunda, ele contou as 200 requisições que usuários reais teriam enviado. Gil Tene chamou esse problema de **omissão coordenada**.

Use uma ferramenta com taxa de chegada constante: `wrk2`, `constant-arrival-rate` no k6, ou o modelo aberto do Gatling. E meça a partir do momento em que a requisição **deveria** ter saído.

## Trade-offs

- **A fórmula de um servidor é pessimista para vários.** Com mais servidores dividindo uma fila, a curva sobe mais tarde. Ela sobe com a mesma brusquidão perto de 100%.
- **Chegadas reais não são tão aleatórias.** Elas vêm em grupos: tarefas agendadas na hora cheia, uma notificação enviada a todos, novas tentativas. É pior que a tabela.
- **A utilização média esconde picos.** 50% em um minuto pode ser 100% durante metade dele.
- **A lei de Little dá médias.** Ela não diz o p99. Para isso, meça.

## Perguntas de Entrevista

- Uma API recebe 300 requisições por segundo e cada uma segura uma conexão por 20 ms. Quantas conexões ficam ocupadas em média, e que tamanho de pool você escolheria?
- A CPU foi de 80% para 90% e o tempo de resposta dobrou. Há um defeito?
- O teste de carga mostrou um p99 de 5 ms, e em produção ele é de 800 ms. Do que você suspeita no teste?
- Quando é melhor separar uma fila em duas?

## Referências

- [John D. C. Little, "A Proof for the Queuing Formula: L = λW", Operations Research, 1961](https://doi.org/10.1287/opre.9.3.383)
- [Dean e Barroso, "The Tail at Scale", Communications of the ACM, 2013](https://doi.org/10.1145/2408776.2408794)
- [wrk2: gerador de carga com vazão constante, com a explicação da omissão coordenada](https://github.com/giltene/wrk2)
