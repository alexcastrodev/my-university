---
version: 1.1
updatedAt: 2026-12-24
title: "Descrevendo Performance: Latência, Tempo de Resposta e Percentis"
description: "A média dizia 60 ms, e uma em cada 50 pessoas esperava 2 segundos. O que são percentis, por que a média de dois p99 deu 898 ms quando o real era 20 ms, e o teste que esconde os pedidos lentos."
difficulty: Beginner
readingTime: 7
tags:
  - Performance
  - Fundamentos
  - Monitoramento
  - SLAs
prerequisites:
  - Estatística básica (média, mediana)
related:
  - label: Rate Limiting
    slug: rate-limiting
  - label: Designing a Metrics Monitoring and Alerting System
    slug: metrics-monitoring-and-alerting-system
  - label: Load Balancing Strategies
    slug: load-balancing-strategies
---

## Visão Geral

De cada 100 pedidos, 98 levam 20 ms e 2 levam 2 segundos. A média é **60 ms**. Ninguém esperou 60 ms: quase todos esperaram 20, e alguns esperaram 2.000. A média descreveu um usuário que não existe.

Esta lição mostra como descrever a velocidade com percentis, e três erros que fazem os números mentirem.

## Percentis

Coloque os tempos em ordem, do mais rápido ao mais lento. O percentil é o tempo em uma posição dessa lista.

| Nome | Significado | No exemplo |
|---|---|---|
| p50, ou mediana | metade levou até esse tempo | 20 ms |
| p99 | 99 de cada 100 levaram até esse tempo | 2.000 ms |
| p99,9 | 999 de cada 1.000 | 2.000 ms |

Use o p50 para a experiência comum e o p99 para a ruim. Com 10.000 pedidos por segundo, 1% são 100 pessoas esperando **a cada segundo**.

A média ainda serve para calcular capacidade, porque ela representa o trabalho total.

## A Página É Tão Lenta Quanto a Chamada Mais Lenta

Se uma página faz várias chamadas, basta uma lenta para atrasá-la. A chance de encontrar pelo menos uma das 1% mais lentas:

| Chamadas por página | Páginas afetadas |
|---|---|
| 1 | 1% |
| 10 | 9,6% |
| 100 | 63,4% |

Com 100 chamadas, o que era raro vira o mais comum. [Hedged requests](retries-backoff-and-hedged-requests) são uma forma de reduzir isso.

## Erro 1: A Média de Percentis

O servidor A respondeu 99.800 pedidos, e o servidor B, que estava com problema, 200.

| | p99 |
|---|---|
| Servidor A | 19 ms |
| Servidor B | 1.776 ms |
| Média dos dois | **898 ms** |
| Real, com todos os pedidos juntos | **20 ms** |

A média de percentis não tem significado, e o erro pode ir para qualquer lado. Isso também vale para juntar minutos e formar uma hora.

A solução é guardar um **histograma**: quantos pedidos caíram em cada faixa de tempo. Contagens podem ser somadas, e o percentil é calculado no fim. No Prometheus:

```
histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))
```

O `sum` vem antes do cálculo do percentil, e nunca depois.

## Erro 2: Medir Só Dentro do Servidor

```mermaid
flowchart LR
    A["Rede"] --> B["Espera na fila"]
    B --> C["Processamento"]
    C --> D["Rede"]
```

O usuário espera por tudo. Um cronômetro dentro do seu código só enxerga o processamento. Quando o servidor está sobrecarregado, a fila cresce e seu cronômetro continua mostrando um número bom.

Meça também no load balancer, ou no navegador do usuário.

## Erro 3: O Teste Que Espera

Muitos testes de carga mandam um pedido, esperam a resposta e só então mandam o próximo. Se o servidor para por 10 segundos, o teste para também, e registra **um** pedido lento. Na vida real, os usuários continuam chegando.

Simulei um servidor que responde em 1 ms e para por 10 segundos em um teste de 100 segundos:

| Teste | Pedidos registrados | p99 |
|---|---|---|
| Espera a resposta antes do próximo | 9.001 | 1 ms |
| Manda 100 por segundo, aconteça o que acontecer | 10.000 | **9.011 ms** |

Isso se chama *coordinated omission*. Use ferramentas com taxa constante, como o `wrk2`, ou o k6 com `constant-arrival-rate`.

## Definir uma Meta

Uma boa meta tem um percentil, um tempo e um período: "99% dos pedidos em menos de 300 ms, em 30 dias".

- O **SLO** é a meta interna.
- O **SLA** é o contrato com o cliente, com multa. Deixe o SLA mais folgado que o SLO.

Diga também o que é contado. Um erro que responde em 2 ms melhora o p99, então meça os erros separadamente.

## Trade-offs

- **Um percentil mais alto** mostra mais problemas, e custa muito mais para melhorar. Depois do p99,9, boa parte é acaso.
- **Poucos pedidos, percentil instável.** Com 100 pedidos, o p99 é só o segundo mais lento.
- **Histogramas são aproximados**: a precisão depende das faixas que você escolhe.

## Perguntas de Entrevista

- Como a média pode ser 60 ms se ninguém esperou 60 ms?
- Por que não se pode calcular a média do p99 de vários servidores?
- Uma página faz 100 chamadas. Quantas páginas encontram as 1% mais lentas?
- Como um teste de carga pode mostrar um p99 de 1 ms em um servidor que parou por 10 segundos?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Capítulo 2, "Defining Nonfunctional Requirements", seção "Describing Performance"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Jeffrey Dean and Luiz André Barroso — "The Tail at Scale", Communications of the ACM 56(2), 2013](https://research.google/pubs/the-tail-at-scale/)
- [Google SRE Book — Chapter 4: Service Level Objectives](https://sre.google/sre-book/service-level-objectives/)
- [Prometheus Documentation — Histograms and Summaries](https://prometheus.io/docs/practices/histograms/)
