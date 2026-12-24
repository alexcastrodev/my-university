---
version: 1.1
updatedAt: 2026-12-24
title: Change Data Capture (CDC)
description: "Ler o log do banco para copiar mudanças para outros sistemas. Procurar mudanças pela data viu 90 de 310, e o log viu todas. O perigo: um slot esquecido segurou 980 MB de arquivos no disco."
difficulty: Intermediate
readingTime: 6
tags:
  - Sistemas Distribuídos
  - Consistência de Dados
  - Arquitetura Orientada a Eventos
  - Streaming
  - Replicação
prerequisites:
  - Noções básicas de replicação de banco de dados
  - Noções básicas de filas de mensagens / brokers
  - The Transactional Outbox Pattern
related:
  - label: The Transactional Outbox Pattern
    slug: outbox-pattern
  - Event Sourcing
  - label: Read/Write Splitting and CQRS-Lite
    slug: read-write-splitting-and-cqrs-lite
  - Log Compaction
---

## Visão Geral

Alterei 100 produtos três vezes e apaguei 10. Uma consulta pela coluna `updated_at` viu **90** das 310 mudanças. O log do banco viu **todas**. Change Data Capture, ou CDC, é usar esse log para contar a outros sistemas o que mudou.

Serve para manter atualizado um índice de busca, um cache ou um data warehouse, sem mudar a aplicação.

Fiz os testes com o PostgreSQL 18.

## Por Que Não Procurar pela Data

| | Consulta por `updated_at` | Log do banco |
|---|---|---|
| Alterações vistas | 90: só o último estado de cada linha | 300 |
| Exclusões vistas | 0 | 10 |

Uma linha apagada não está mais na tabela, então nenhuma consulta a encontra. Os estados do meio também somem. E uma transação que começou antes e terminou depois da sua consulta pode ser esquecida.

Se você só precisa do estado atual, e marca as exclusões com uma coluna em vez de apagar, a consulta pela data pode bastar. É muito mais simples.

## Como Funciona

Todo banco grava as mudanças em um log antes de qualquer outra coisa. Ele usa isso para se recuperar de uma queda e para alimentar réplicas. O CDC lê o mesmo log.

```mermaid
flowchart LR
    A["Aplicação"] --> D[("Banco")]
    D -->|"log"| C["Debezium"]
    C --> K["Kafka"]
    K --> S["Busca"]
    K --> H["Cache"]
```

As mudanças chegam na ordem de confirmação. A aplicação não sabe que isso existe.

O log não tem o histórico inteiro. Por isso a ferramenta primeiro copia a tabela toda, e depois acompanha as mudanças.

No PostgreSQL, o leitor precisa de um **slot de replicação**. Ele guarda a posição em que o leitor parou:

```sql
SELECT pg_create_logical_replication_slot('search', 'pgoutput');
```

Isso exige `wal_level = logical` e uma reinicialização.

## O Perigo: O Slot Esquecido

O banco não apaga o log enquanto o slot precisar dele. Se o leitor para, os arquivos se acumulam. Deixei um slot sem leitor e fiz inserções:

| | Log guardado para o slot |
|---|---|
| Antes | 75 kB |
| Depois | 980 MB |

Por padrão **não há limite**: o disco enche, e o banco para. É o acidente mais comum com CDC. Duas proteções:

```sql
ALTER SYSTEM SET max_slot_wal_keep_size = '20GB';

SELECT slot_name, active, wal_status,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS kept
FROM pg_replication_slots;
```

Com o limite, o banco se salva e o slot se perde: o leitor vai precisar copiar tudo de novo. Acompanhe a segunda consulta com um alerta, e apague um slot que não é mais usado com `pg_drop_replication_slot`.

## O Que Vem Dentro

Duas surpresas no conteúdo do evento:

- **Uma exclusão só traz a chave primária.** As outras colunas não estão lá.
- **Um texto grande que não mudou não vem.** No lugar vem uma marca, `unchanged-toast-datum`. Se seu código grava isso no índice de busca, estraga o dado.

`ALTER TABLE products REPLICA IDENTITY FULL` faz a linha antiga vir completa. O custo: a alteração de um número ocupou 6.693 bytes no evento, por causa de um texto grande na linha.

## Sua Tabela Vira um Contrato

Quem lê os eventos depende dos nomes das suas colunas. Renomear uma quebra outro sistema, e ninguém avisa você.

Para evitar isso, grave os eventos em uma tabela separada, com um formato escolhido por você, e leia só essa. É o [padrão outbox](outbox-pattern).

## Trade-offs

- **Não perde mudanças**, e não pesa nas consultas da aplicação.
- **Um sistema a mais** para instalar, acompanhar e atualizar.
- **Existe um atraso.** A busca pode mostrar um preço antigo por alguns momentos.
- **Pode repetir eventos** depois de uma falha. O consumidor precisa ser [idempotente](idempotency).

## Perguntas de Entrevista

- Que mudanças uma consulta por `updated_at` não vê?
- O que acontece com o banco se o leitor do CDC para por dias?
- O que vem no evento de uma exclusão, por padrão?
- Por que é arriscado outros sistemas lerem as mudanças das suas tabelas internas?

## Referências

- Martin Kleppmann, [*Designing Data-Intensive Applications*, 2nd Edition](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/) (O'Reilly) — Capítulo 12, "Stream Processing," seções "Databases and Streams" e "State, Streams, and Immutability"
- [Debezium Documentation — Features](https://debezium.io/documentation/reference/stable/features.html)
- [PostgreSQL Documentation — Logical Replication](https://www.postgresql.org/docs/current/logical-replication.html)
- [Google Cloud — Datastream Overview](https://cloud.google.com/datastream/docs/overview) (um serviço CDC gerenciado, um dentre vários — o modo CDC do AWS DMS e os conectores CDC gerenciados da Confluent resolvem o mesmo problema)
- [Netflix Tech Blog — DBLog: A Generic Change-Data-Capture Framework](https://netflixtechblog.com/dblog-a-generic-change-data-capture-framework-69351fb9099b)
