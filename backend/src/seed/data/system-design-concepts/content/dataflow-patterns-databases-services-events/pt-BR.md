---
version: 1.1
updatedAt: 2026-12-24
title: "Padrões de Dataflow: Bancos de Dados, Serviços e Eventos"
description: "Dez serviços em cadeia, cada um com 99,9%, ficam 87 horas fora por ano. Banco, chamada ou evento: três formas de passar dados entre programas, e qual usar em cada caso."
difficulty: Intermediate
readingTime: 5
tags:
  - Design de API
  - Arquitetura Orientada a Eventos
  - Sistemas Distribuídos
  - Modelagem de Dados
prerequisites:
  - Data Encoding Formats and Schema Evolution
related:
  - label: Data Encoding Formats and Schema Evolution
    slug: data-encoding-formats-and-schema-evolution
  - label: "Message Brokers: Queues vs. Log-Based Streaming"
    slug: message-brokers-queues-vs-logs
  - label: "The Trouble with Distributed Systems: Partial Failures, Clocks, and Pauses"
    slug: distributed-systems-partial-failures
---

## Visão Geral

Um serviço com 99,9% de disponibilidade fica 9 horas fora por ano. Coloque dez em cadeia, cada um chamando o próximo, e o conjunto fica **87 horas** fora. Nenhum serviço piorou. É a forma de ligá-los.

Dados passam de um programa a outro de três formas: por um **banco**, por uma **chamada** ou por um **evento**. Esta lição compara as três.

Os números de disponibilidade são calculados, supondo falhas independentes.

## As Três Formas

```mermaid
flowchart TB
    subgraph S3["Evento: vários, depois"]
        A3["Pedido"] --> E["Fila ou log"]
        E --> B3["E-mail"]
        E --> C3["Estoque"]
    end
    subgraph S2["Chamada: um, agora"]
        A2["Pedido"] -->|"espera"| B2["Pagamento"]
    end
    subgraph S1["Banco: depois, quem ler"]
        A1["Quem grava"] --> D[("Tabela")] --> B1["Quem lê"]
    end
```

| | Banco | Chamada | Evento |
|---|---|---|---|
| Os dois precisam estar rodando? | não | **sim** | não |
| Existe resposta? | não | sim, na hora | não |
| Quem envia sabe quem recebe? | não | sim | não |
| Principal problema | todos dependem das tabelas | a falha passa de um a outro | mais difícil de acompanhar |

## Pelo Banco

O mais simples: um programa grava, outro lê depois. Ótimo **dentro** da mesma aplicação.

Entre equipes, é uma armadilha. As tabelas viram um contrato que ninguém assinou: mudar uma coluna quebra o programa de outra equipe. Se precisa compartilhar, ofereça uma view ou uma tabela separada, e mantenha a original livre para mudar.

Dados antigos também ficam ali por anos. O código de hoje precisa ler o que o código de 2021 gravou: veja [Formatos de Codificação de Dados](data-encoding-formats-and-schema-evolution).

## Por uma Chamada

Você pede e espera a resposta (REST, gRPC). É o certo quando você precisa do resultado **para continuar**: "o cartão foi aceito?".

A chamada parece uma função comum, e não é:

- Pode levar 1 ms ou 10 segundos.
- Pode falhar sem você saber se foi executada: veja [Falhas Parciais](distributed-systems-partial-failures).
- Se o outro está fora, você está fora também.

| Serviços em cadeia, 99,9% cada | Disponibilidade total | Fora por ano |
|---|---|---|
| 1 | 99,9% | 9 horas |
| 5 | 99,5% | 44 horas |
| 10 | 99,0% | **87 horas** |

Então toda chamada precisa de um limite de tempo, e de um plano para quando falhar. E a cadeia deve ser curta: um serviço chamando três ao mesmo tempo é melhor que quatro em fila, embora ainda dependa de todos.

## Por um Evento

"O pedido foi criado." Quem tiver interesse recebe depois, por uma fila ou um log. Se o serviço de e-mail está fora, a mensagem espera. Adicionar um novo interessado não muda quem envia.

O que isso custa:

- **O resultado chega depois.** A tela precisa dizer "processando".
- **Pode chegar repetido**: quem recebe precisa lidar com isso. Veja [Idempotência](idempotency).
- **Acompanhar um pedido** por cinco serviços exige um identificador de rastreamento.
- **Gravar no banco e mandar o evento** são dois passos, e um pode falhar: veja [Outbox](outbox-pattern).

Um evento diz o que **aconteceu** (`OrderCreated`), e não o que fazer (`SendEmail`). Com uma ordem, quem envia volta a conhecer quem recebe.

## Escolher

1. É a mesma aplicação? **Banco**, ou uma chamada de função comum.
2. Preciso da resposta para continuar? **Chamada**.
3. Todo o resto: **evento**.

Em uma compra, cobrar o cartão é uma chamada. O e-mail, o relatório de estoque e os pontos de fidelidade são eventos. Assim, com o serviço de e-mail fora, a loja continua vendendo.

## Trade-offs

- **Banco**: simples, e amarra quem o compartilha.
- **Chamada**: resposta imediata, e a falha de um vira a falha de todos.
- **Evento**: serviços independentes, e um resultado que chega depois.

## Perguntas de Entrevista

- Por que dez serviços com 99,9% dão 99,0%?
- Quando uma chamada é melhor que um evento?
- Qual é o perigo de duas equipes usarem a mesma tabela?
- Qual é a diferença entre `OrderCreated` e `SendEmail`?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Capítulo 5, "Encoding and Evolution", seção "Modes of Dataflow"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Temporal Documentation — Understanding Temporal: Durable Execution](https://docs.temporal.io/evaluate/understanding-temporal)
- [AWS Documentation — What is AWS Step Functions?](https://docs.aws.amazon.com/step-functions/latest/dg/welcome.html)
- [Brandur Leach (Stripe) — Designing Robust and Predictable APIs with Idempotency](https://stripe.com/blog/idempotency)
