---
version: 1.1
updatedAt: 2026-12-24
title: "Processamento de Stream: Tempo e Janelas"
description: "A rede parou por 5 minutos e o gráfico mostrou zero vendas, e depois 60 mil em um minuto. A hora do evento contra a hora da chegada, quanto esperar pelos atrasados, e o relógio errado do celular."
difficulty: Advanced
readingTime: 5
tags:
  - Processamento de Stream
  - Tempo de Evento
  - Watermarks
  - Janelamento
prerequisites:
  - Message Brokers: Queues vs Logs
related:
  - label: "Message Brokers: Queues vs Logs"
    slug: message-brokers-queues-vs-logs
  - label: "Change Data Capture"
    slug: change-data-capture
  - label: "Stream Joins and Exactly-Once Processing"
    slug: stream-joins-and-exactly-once
---

## Visão Geral

O painel mostrou zero vendas por 5 minutos, e depois um pico de 60 mil em um só. A equipe foi chamada. Na verdade, as vendas foram normais o tempo todo: só a rede tinha parado, e tudo chegou junto.

O painel contava pela hora da **chegada**. Esta lição mostra como contar pela hora em que cada coisa **aconteceu**, e o que fazer com o que chega atrasado.

Os números são de uma simulação com 600 mil eventos em uma hora.

## Duas Horas

- **Hora do evento**: quando aconteceu. Vem dentro da mensagem.
- **Hora do processamento**: quando o seu programa recebeu.

| Minuto | 19 | 20 a 24 | 25 | 26 |
|---|---|---|---|---|
| Pela chegada | 10.021 | **0** | **60.097** | 9.836 |
| Pelo evento | 10.072 | cerca de 10.000 cada | 10.107 | 9.888 |

Use a hora do evento para tudo que é sobre o **negócio**. A hora da chegada serve para uma pergunta: "meu programa está recebendo mensagens?".

Isso também protege o reprocessamento. Se você ler hoje de novo as mensagens de ontem, pela chegada todas seriam de hoje.

## Janelas

Um fluxo não termina, então você soma por pedaços de tempo:

| Janela | Exemplo |
|---|---|
| Fixa | cada minuto: 10:00, 10:01 |
| Deslizante | os últimos 5 minutos, atualizados a cada minuto |
| Sessão | enquanto o usuário está ativo, até 30 minutos sem ações |

## Quanto Esperar

São 10:01. Posso fechar a janela das 10:00? Pode haver mensagens a caminho. O programa usa uma **marca d'água** (*watermark*): "acredito que já recebi tudo até esta hora". Em geral, é a maior hora vista, menos uma tolerância.

```mermaid
flowchart LR
    E["Evento das 10:00:58, chega atrasado"] --> Q{"A marca já passou de 10:01?"}
    Q -->|"não"| I["Entra na janela"]
    Q -->|"sim"| L["Atrasado: descartar, corrigir ou separar"]
```

Na simulação, 2% atrasaram até 2 minutos e 0,2% mais de 10 minutos, como celulares sem sinal:

| Tolerância | Eventos que acharam a janela fechada |
|---|---|
| 0 s | 2,91% |
| 5 s | 1,44% |
| 60 s | 0,61% |
| 120 s | **0,18%** |

Esperar mais perde menos e atrasa o resultado. E **nunca chega a zero**: algum celular vai ligar amanhã.

Então decida o que fazer com os atrasados:

- **Descartar e contar quantos.** Bom para monitoramento.
- **Corrigir o resultado já publicado.** Quem lê precisa aceitar um número que muda.
- **Separar**, e calcular de novo à noite em um [lote](batch-processing-in-distributed-systems). Bom para faturas.

Um problema comum: se uma partição para de receber mensagens, a marca não avança, e **nenhuma janela fecha**. Configure o tempo para ignorar uma fonte parada (`withIdleness`, no Flink).

## O Relógio Errado do Celular

A hora do evento vem do aparelho do usuário, e pode estar errada. Mande três horas: a do evento e a do envio, as duas pelo celular, e anote a chegada no servidor.

`certa = evento + (chegada - envio)`

Com um relógio 2 horas atrasado, um evento de 5 minutos antes aparecia como de 2 horas e 5 minutos antes. Com a correção, o erro foi de 1 segundo, que era o tempo da viagem.

## Você Precisa?

Ferramentas como Flink e Kafka Streams cuidam das janelas, do estado e da recuperação. Para poucos números, uma tabela no banco com `GROUP BY` do minuto do **evento** resolve, e os atrasados entram sozinhos.

## Trade-offs

- **Pelo evento** é o certo, e exige decidir quanto esperar.
- **Pela chegada** é simples, e mente quando há atraso.
- **Janelas longas** guardam mais dados na memória.

## Perguntas de Entrevista

- Por que o painel mostrou um pico que não existia?
- O que é uma marca d'água?
- O que fazer com um evento que chega depois que a janela fechou?
- Como corrigir a hora de um celular com o relógio errado?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 12, "Stream Processing", seções "Uses of Stream Processing" e "Reasoning About Time"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Tyler Akidau — "The world beyond batch: Streaming 101" (O'Reilly Radar)](https://www.oreilly.com/radar/the-world-beyond-batch-streaming-101/)
- [Tyler Akidau — "The world beyond batch: Streaming 102" (O'Reilly Radar)](https://www.oreilly.com/radar/the-world-beyond-batch-streaming-102/)
- [Akidau et al. — "The Dataflow Model: A Practical Approach to Balancing Correctness, Latency, and Cost in Massive-Scale, Unbounded, Out-of-Order Data Processing" (VLDB 2015)](https://www.vldb.org/pvldb/vol8/p1792-Akidau.pdf)
- [Apache Flink documentation — "Generating Watermarks"](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/event-time/generating_watermarks/)
- [Apache Beam Programming Guide — "Windowing"](https://beam.apache.org/documentation/programming-guide/#windowing)
- [Apache Kafka documentation — "Windowing" in the Kafka Streams DSL](https://kafka.apache.org/documentation/streams/developer-guide/dsl-api.html#windowing)
