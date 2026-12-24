---
version: 1.1
updatedAt: 2026-12-24
title: "O Padrão Outbox Transacional"
description: "Como gravar no banco e mandar uma mensagem sem perder nenhum dos dois. Um jeito comum de ler a tabela perdeu 873 de 2.000 eventos. Ordem, vários leitores, e uma versão que não perdeu nada."
difficulty: Intermediate
readingTime: 7
tags:
  - Sistemas Distribuídos
  - Mensageria
  - Consistência de Dados
  - Arquitetura Orientada a Eventos
  - Microsserviços
prerequisites:
  - Transações de banco de dados (ACID)
  - Noções básicas de filas de mensagens / brokers
  - Consistência eventual
related:
  - label: "Change Data Capture (CDC)"
    slug: change-data-capture
  - label: "The Saga Pattern"
    slug: saga-pattern
  - label: "Event Sourcing and CQRS"
    slug: event-sourcing-and-cqrs
  - label: "Distributed Transactions and Two-Phase Commit"
    slug: distributed-transactions-and-two-phase-commit
---

## Visão Geral

O padrão outbox existe para que nenhum evento se perca. Mesmo assim, um jeito comum de implementá-lo perdeu **873 de 2.000** eventos no meu teste, sem nenhum erro. Esta lição mostra o padrão, essa armadilha e uma versão que não perdeu nenhum.

O problema que ele resolve: ao salvar um pedido, você precisa gravar no banco **e** mandar uma mensagem. São dois sistemas. Se a aplicação cair entre os dois, um aconteceu e o outro não.

Rodei tudo com o PostgreSQL 18.

## O Problema

```java
@Transactional
void placeOrder(Order order) {
    orders.save(order);
    kafka.send("orders", new OrderCreated(order.getId()));
}
```

`@Transactional` não inclui o Kafka. A transação só é confirmada quando o método termina, e a mensagem sai antes disso:

- Se a confirmação falhar, os outros receberam um pedido que **não existe**.
- Se você mandar depois de confirmar e a aplicação cair no meio, o pedido existe e **ninguém sabe**.

## A Solução

Grave a mensagem em uma tabela do mesmo banco, na mesma transação. As duas coisas são salvas, ou nenhuma é. Outro processo lê a tabela e envia.

```mermaid
flowchart LR
    A["Aplicação"] -->|"uma transação"| D[("pedidos + outbox")]
    D --> R["Leitor"]
    R --> K["Broker"]
```

```sql
CREATE TABLE outbox (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  aggregate  text NOT NULL,
  type       text NOT NULL,
  payload    jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
```

## A Armadilha: Guardar o Último Id

Parece natural guardar o último `id` lido e buscar os maiores:

```sql
SELECT * FROM outbox WHERE id > $1 ORDER BY id;
```

O `id` é dado quando a linha é inserida, e a linha só aparece quando a transação é confirmada. A transação A pega o 10 e é lenta. A B pega o 11 e confirma. O leitor vê o 11 e guarda esse número. Quando o 10 aparece, ninguém mais procura por ele.

Com 20 transações ao mesmo tempo e 2.000 eventos, **873 nunca foram enviados**.

A solução é não guardar posição. Leia o que está na tabela, envie e apague o que foi enviado:

```sql
BEGIN;
SELECT pg_try_advisory_xact_lock(42);
SELECT * FROM outbox ORDER BY id LIMIT 100;
-- envie, e espere a confirmação do broker
DELETE FROM outbox WHERE id = ANY($1);
COMMIT;
```

Se a trava devolver `false`, outro leitor está trabalhando: espere e tente de novo.

## Vários Leitores

Coloquei 4 leitores ao mesmo tempo, com 2.000 eventos:

| Como | Enviados | Fora de ordem no mesmo pedido |
|---|---|---|
| Sem trava | 8.000: cada um enviado 4 vezes | 0 |
| `FOR UPDATE SKIP LOCKED` | 2.000 | **48** |
| Um por vez, com a trava acima | 2.000 | 0 |

`SKIP LOCKED` divide o trabalho e é mais rápido, mas quebra a ordem: "cancelado" pode chegar antes de "pago". Use quando a ordem não importa. Se importa, um leitor ativo basta para a maioria dos sistemas, e os outros ficam de reserva.

## Ordene por `id`, e Não por Data

No PostgreSQL, `now()` é a hora em que a transação **começou**. Uma transação começou antes, esperou, e cancelou um pedido que outra tinha acabado de pagar:

| Ordenar por | Resultado |
|---|---|
| `created_at` | cancelado, pago: **errado** |
| `id` | pago, cancelado: certo |

Para isso funcionar, altere primeiro a linha do pedido, e insira o evento depois. A trava na linha coloca as duas transações em fila.

## Pode Enviar Duas Vezes

Se o leitor cair depois de enviar e antes de apagar, ele envia de novo. É o preço de nunca perder. Por isso o consumidor precisa ser [idempotente](idempotency): mande o `id` com a mensagem, e ignore os repetidos.

## Enviar Mais Rápido

Olhar a tabela a cada segundo dá até 1 segundo de atraso. Com `LISTEN` e `NOTIFY`, o aviso chegou em 0,6 ms. Mantenha também a leitura periódica, porque um aviso se perde se o leitor estiver desconectado.

O outro caminho é ler o log do banco com uma ferramenta como o Debezium: veja [Change Data Capture](change-data-capture). É mais rápido e tem um sistema a mais para cuidar.

## Trade-offs

- **Uma tabela a mais**, que precisa ficar pequena. Apagar depois de enviar resolve.
- **Existe um atraso** entre o pedido e a mensagem.
- **Para poucos eventos e um banco**, é a solução mais simples que não perde dados.

## Perguntas de Entrevista

- Por que `@Transactional` não protege uma mensagem enviada ao Kafka?
- Como a leitura por `id > último` pode perder eventos?
- O que o `SKIP LOCKED` faz com a ordem dos eventos?
- Por que o consumidor precisa aceitar mensagens repetidas?

## Referências

- Chris Richardson, *Microservices Patterns* (Manning, 2018) — Capítulo 3, "Interprocess communication in a microservice architecture" / mensageria transacional.
- [microservices.io — Pattern: Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)
- Gunnar Morling, ["Reliable Microservices Data Exchange With the Outbox Pattern"](https://debezium.io/blog/2019/02/19/reliable-microservices-data-exchange-with-the-outbox-pattern/) (Debezium blog, 2019)
- [Debezium Documentation — Outbox Event Router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html)
