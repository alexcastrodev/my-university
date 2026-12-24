---
version: 1.1
updatedAt: 2026-12-24
title: "Projetando um Sistema de Monitoramento de Métricas e Alertas"
description: "Um alerta sem tempo de espera tocou 41 vezes em um dia com um único problema real. Com 5 minutos de espera, uma vez. O que medir, por que a média de p99 mente, e a etiqueta que derruba o monitoramento."
difficulty: Intermediate
readingTime: 5
tags:
  - Observabilidade
  - Dados de Séries Temporais
  - Escalabilidade
  - Alertas
prerequisites:
  - Fundamentos de filas de mensagens
  - Processamento em lote vs. streaming
related:
  - {label: "Designing a Distributed Message Queue", slug: distributed-message-queue-design}
  - {label: "Batch Processing in Distributed Systems", slug: batch-processing-in-distributed-systems}
  - {label: "Message Brokers: Queues vs. Log-Based Streaming", slug: message-brokers-queues-vs-logs}
---

## Visão Geral

Simulei um dia de uso de CPU, com uma medição por minuto, alguns picos rápidos e **um** problema real de 30 minutos. Um alerta "acima de 90%" tocou **41 vezes**. "Acima de 90% por 5 minutos" tocou **uma vez**.

Depois do décimo alarme falso, ninguém olha mais. Esta lição mostra como coletar, guardar e avisar de um jeito em que as pessoas continuem confiando.

Os resultados são de simulações em Node.js 24.

## O Projeto

```mermaid
flowchart LR
    A["Seus serviços: /metrics"] -->|"coleta a cada 15 s"| P["Prometheus"]
    P --> T[("Séries temporais")]
    T --> G["Painéis: Grafana"]
    T --> R["Regras de alerta"]
    R --> M["Alertmanager: agrupa e silencia"]
    M --> H["Quem está de plantão"]
```

Não escreva o seu: Prometheus e Grafana são gratuitos, e há serviços pagos.

E tenha um monitor externo, fora da sua infraestrutura. Se tudo cair junto, o monitoramento cai também e ninguém avisa.

## O Que Medir

Comece pelo que o **usuário** sente, em cada serviço:

| | Pergunta |
|---|---|
| Tráfego | quantos pedidos por segundo? |
| Erros | que fração falha? |
| Latência | quanto levam os 1% mais lentos? |
| Saturação | quanto resta de memória, disco, conexões? |

100% de CPU com respostas rápidas não é um problema. 20% de CPU com 5% de erros é.

## Compressão

Uma medição é uma hora e um número: 16 bytes. Em uma série, quase tudo se repete. O Facebook (Gorilla) propôs guardar só a diferença. Calculei o tamanho com uma medição a cada 10 segundos por um dia:

| Série | Bytes por medição |
|---|---|
| Sem compressão | 16 |
| Quase nunca muda | **0,25** |
| Contador de pedidos | 2,14 |
| CPU com uma casa decimal | 6,90 |

É por isso que um banco especializado guarda milhões de séries em uma máquina comum.

## A Etiqueta Que Derruba Tudo

Cada combinação de etiquetas (*labels*) é uma **série nova**. 100 métricas em 1.000 servidores são 100 mil séries. Ponha `user_id` em **uma** métrica, com 1 milhão de usuários, e são mais 1 milhão.

Etiquetas: método, rota, status, região. Nunca: usuário, e-mail, identificador do pedido, endereço completo com os parâmetros. Esses vão para os [logs e traces](distributed-tracing-and-observability).

## Não Existe Média de p99

O servidor A responde em 10 a 20 ms, e o servidor B, com problemas, em 500 a 1.000 ms:

| Tráfego de B | Média dos dois p99 | p99 real |
|---|---|---|
| 10% | 508 ms | **949 ms** |
| 0,5% | 509 ms | **20 ms** |

A média deu quase o mesmo número em duas situações opostas. Use **histogramas**, que contam quantos pedidos caíram em cada faixa de tempo, e podem ser somados:

```text
histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))
```

O mesmo vale para juntar minutos em horas: guarde o histograma, e não o p99.

## Alertas Que Merecem Acordar Alguém

```yaml
groups:
  - name: api
    rules:
      - alert: HighErrorRate
        expr: |
          sum(rate(http_requests_total{status=~"5.."}[5m]))
            / sum(rate(http_requests_total[5m])) > 0.05
        for: 5m
        labels:
          severity: page
        annotations:
          summary: More than 5% of the requests fail
```

- **`for: 5m`** ignora picos rápidos.
- **Avise pelo sintoma** ("5% dos pedidos falham"), e não por cada causa possível.
- **Todo alerta precisa de uma ação.** Se a resposta é "esperar passar", apague.
- **Dois níveis**: acordar alguém, ou abrir uma tarefa para amanhã.
- **Avise pela ausência.** Se o serviço para de mandar métricas, a regra acima fica sem dados e não diz nada.

O passo seguinte é avisar por quanto do orçamento de erros do mês está sendo gasto: veja [SLOs](slos-slis-and-error-budgets).

## Por Quanto Tempo Guardar

15 segundos de detalhe por algumas semanas, e uma média (com mínimo e máximo) por hora por alguns anos. Os dados antigos servem para comparar meses, e não para investigar um pico.

## Trade-offs

- **Coletar** (*pull*, como no Prometheus): descobre quando um alvo some, e não serve para tarefas que duram segundos.
- **Enviar** (*push*, como no OpenTelemetry): atravessa redes e serve para tarefas curtas, e o silêncio é ambíguo.
- **Mais detalhe**: você vê picos rápidos, e paga por mais armazenamento.

## Perguntas de Entrevista

- Por que um alerta precisa de um tempo de espera?
- Por que não dá para tirar a média do p99 de dois servidores?
- O que acontece ao pôr `user_id` em uma etiqueta?
- Quem avisa quando o monitoramento cai?

## Referências

- [Alex Xu e Sahn Lam, "System Design Interview – An Insider's Guide, Volume 2" (ByteByteGo, 2022) — Capítulo 5, "Metrics Monitoring and Alerting System"](https://bytebytego.com)
- [Documentação do Prometheus — Data Model and Overview](https://prometheus.io/docs/concepts/data_model/)
- [Blog do Prometheus — "Pull doesn't scale — or does it?"](https://prometheus.io/blog/2016/07/23/pull-does-not-scale-or-does-it/)
- [Pelkonen et al., "Gorilla: A Fast, Scalable, In-Memory Time Series Database" (VLDB 2015)](http://www.vldb.org/pvldb/vol8/p1816-teller.pdf)
