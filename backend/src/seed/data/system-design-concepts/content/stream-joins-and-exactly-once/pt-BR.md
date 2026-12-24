---
version: 1.1
updatedAt: 2026-12-24
title: "Joins de Stream e Processamento Exactly-Once"
description: "Um processador Kafka caiu duas vezes. Confirmando antes, 40 de 600 mensagens sumiram. Confirmando depois, 40 se repetiram. Com transação, nenhuma, mas só para quem lê do jeito certo. E como juntar uma venda com o preço daquele momento."
difficulty: Advanced
readingTime: 6
tags:
  - Processamento de Stream
  - Tolerância a Falhas
  - Arquitetura Orientada a Eventos
  - Sistemas Distribuídos
prerequisites:
  - Stream Processing: Time and Windows
related:
  - label: "Message Brokers: Queues vs Logs"
    slug: message-brokers-queues-vs-logs
  - label: "Change Data Capture"
    slug: change-data-capture
  - label: "Distributed Transactions and Two-Phase Commit"
    slug: distributed-transactions-and-two-phase-commit
  - label: "Stream Processing: Time and Windows"
    slug: stream-processing-time-and-windows
---

## Visão Geral

Um programa lê mensagens do Kafka, transforma e grava em outro tópico. Eu o fiz cair duas vezes no meio de 600 mensagens. Dependendo de **quando** ele confirmava a leitura, 40 mensagens sumiram ou 40 se repetiram.

Esta lição mostra como conseguir "exatamente uma vez", o que esse nome esconde, e como juntar dados que não param de chegar.

Fiz os testes com o Kafka 4.3 e o `kafkajs`, em grupos de 20 mensagens.

## Quando Confirmar

O programa faz duas coisas: grava o resultado e confirma a leitura. A queda pode acontecer entre as duas.

```mermaid
flowchart LR
    R["Lê 20"] --> A{"O que vem primeiro?"}
    A -->|"confirmar"| B["queda: 20 perdidas"]
    A -->|"gravar"| C["queda: 20 repetidas"]
    A -->|"os dois em uma transação"| D["queda: volta, e faz de novo"]
```

| 600 mensagens, 2 quedas | Perdidas | Repetidas |
|---|---|---|
| Confirmar antes | **40** | 0 |
| Confirmar depois | 0 | **40** |
| Transação do Kafka, leitor `read_committed` | 0 | 0 |
| Transação do Kafka, leitor comum | 0 | **40** |

Veja a última linha. A transação era a mesma. Mas o padrão do leitor é `read_uncommitted`, que entrega também o que foi cancelado. **Configure `isolation.level=read_committed` em quem lê.** Sem isso, a transação não ajuda.

No Kafka Streams, uma linha faz tudo do lado do processamento: `processing.guarantee=exactly_once_v2`.

## O Que "Exatamente Uma Vez" Não Cobre

A transação vale **dentro do Kafka**. Se o programa manda um e-mail ou cobra um cartão, uma repetição repete o efeito.

A mensagem sempre é processada de novo depois de uma falha. O que dá para garantir é que o **efeito** aconteça uma vez. Quando o destino é o seu banco, grave o resultado e o identificador da mensagem na mesma transação:

```sql
CREATE TABLE processed (event_id uuid PRIMARY KEY);
```

Se o identificador já está lá, ignore a mensagem. Isso funciona com qualquer fila, sem transações do Kafka. Para serviços externos, mande uma [chave de idempotência](idempotency).

## Juntar Fluxos

| Junção | Exemplo | O que precisa guardar |
|---|---|---|
| Fluxo com fluxo | busca e clique, até 10 minutos depois | os dois, pela duração da janela |
| Fluxo com tabela | venda e dados do cliente | uma cópia da tabela, atualizada |
| Tabela com tabela | publicações e seguidores | as duas inteiras |

Na primeira, defina o limite de tempo. Sem ele, a memória cresce para sempre, esperando cliques que não virão.

Na segunda, não consulte o banco para cada mensagem: é lento, e o sobrecarrega. Mantenha uma cópia local, atualizada por [CDC](change-data-capture).

## O Preço de Hoje na Venda de Ontem

A cópia da tabela tem o valor **atual**. Se você processar vendas antigas de novo, a soma muda:

| Quatro vendas, o preço foi de 10 para 12 no meio | Total |
|---|---|
| Preço do momento da venda | **44** |
| Preço de hoje | 48 |

Ninguém recebe erro, e a fatura do mês passado não bate mais. Duas soluções:

1. **Grave o preço na venda**, quando ela acontece. É a mais simples.
2. **Guarde a validade** de cada preço, e junte pela data da venda:

```sql
SELECT s.*, p.price
FROM sales s
JOIN prices p ON p.product_id = s.product_id
  AND s.sold_at >= p.valid_from
  AND s.sold_at <  p.valid_to;
```

## Trade-offs

- **Confirmar depois**, com uma repetição que não causa efeito, é a escolha mais comum, e a mais simples.
- **A transação do Kafka** resolve de Kafka para Kafka, e acrescenta atraso: quem lê espera a confirmação.
- **Guardar estado** para juntar exige memória, disco e um plano para recuperá-lo.

## Perguntas de Entrevista

- O que acontece se o programa cai entre confirmar e gravar?
- Por que houve repetições mesmo com transação?
- Como garantir um único efeito no seu banco?
- Por que juntar com o preço atual muda o total de vendas antigas?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2ª Edição (O'Reilly) — Capítulo 12, "Stream Processing", seções "Stream Joins" e "Fault Tolerance"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Apache Flink Documentation — "Stateful Stream Processing"](https://nightlies.apache.org/flink/flink-docs-master/docs/concepts/stateful-stream-processing/)
- [Paris Carbone, Gyula Fóra, Stephan Ewen, Seif Haridi, e Kostas Tzoumas — "Lightweight Asynchronous Snapshots for Distributed Dataflows"](https://arxiv.org/abs/1506.08603)
- [Neha Narkhede e Guozhang Wang — "Exactly-Once Semantics Are Possible: Here's How Kafka Does It"](https://www.confluent.io/blog/exactly-once-semantics-are-possible-heres-how-apache-kafka-does-it/)
- [Apurva Mehta — "Transactions in Apache Kafka"](https://www.confluent.io/blog/transactions-apache-kafka/)
- [Jay Kreps — "Why Local State Is a Fundamental Primitive in Stream Processing"](https://www.oreilly.com/content/why-local-state-is-a-fundamental-primitive-in-stream-processing/)
