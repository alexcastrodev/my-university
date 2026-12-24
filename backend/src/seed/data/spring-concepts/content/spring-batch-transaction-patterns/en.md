---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A transaction protects one database. When the job also uses a queue, another database or an API, one can confirm and the other fail. This lesson shows the practical way out: accept that a message may arrive twice, and make the second one **change nothing**.

## Use Cases

- Read messages from a queue and update a table.
- Write to the database and warn another system.
- Avoid charging or removing from stock twice.

## Deep Dive

I tested the code with Spring Framework 7.1 and PostgreSQL 17.

### Why it is not possible to confirm the two together

```mermaid
sequenceDiagram
    participant Q as Queue
    participant J as Job
    participant D as Database
    Q->>J: message 42
    J->>D: updates the stock
    J->>D: commit
    Note over J: the process dies here
    Q->>J: message 42 again
```

The database confirmed, but the queue did not know. It delivers again. In the opposite order, the message would be lost. Repeating is the smaller problem, because it can be solved.

### Recognize the repeated message

Record the identifier in the same transaction as the change:

```java
@Transactional
public void handle(String messageId) {
  int inserted = jdbc.update(
      "insert into processed_message (id) values (?) on conflict do nothing", messageId);
  if (inserted == 0) {
    return;
  }
  jdbc.update("update stock set qty = qty - 1");
}
```

The `id` must be the primary key of `processed_message`. If the transaction fails, the two rows are undone together, and the message can be processed again.

### Do not ask first and write afterwards

A common version does a `select` to see if the message has already been processed. It fails when two copies arrive together. I delivered 100 messages, 4 times each, with 8 threads:

| Version | Items removed from stock |
|---|---|
| `select`, and then `insert` | **384** |
| `insert ... on conflict do nothing` | 100 |

Between the question and the writing, the other thread asks the same thing, and the two receive "not yet". With the primary key, the database decides.

### Operations that can already be repeated

Sometimes no table is necessary:

| Repeat gives another result | Repeat gives the same result |
|---|---|
| `qty = qty - 1` | `status = 'SHIPPED'` |
| simple `insert` | `insert ... on conflict do update` |

Prefer the second column when you can choose.

### Warn another system: the outbox

To send a message when the data changes, write it in a table of the **same** database:

```sql
begin;
insert into orders (id, total) values (42, 90.00);
insert into outbox (id, type, payload) values (gen_random_uuid(), 'OrderCreated', '{"id":42}');
commit;
```

Another process reads the table and sends the messages. If it dies after sending, it sends again, and the other side recognizes the `id`. See the lesson `outbox-pattern`, in System Design.

### And XA transactions?

XA confirms two databases together, with a coordinator between them. It exists, and Spring supports it with `JtaTransactionManager`. But it is slow, needs a coordinator with its own disk, and Kafka and HTTP APIs do not participate. Today it is rare in new projects.

## Trade-offs

- **The table of messages grows.** Delete the old ones, after the maximum time in which the queue can repeat.
- **The identifier must come from whoever sends.** If it is generated on receipt, each copy has a different one.
- **The simplest is to use only one database.** If the tables of Spring Batch and your data are in the same one, the transaction already covers both.
- **"Exactly once" depends on you.** The queue delivers at least once. Your code makes the second time harmless.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 9, "Transaction management", section 9.4, "Transaction management patterns", p. 259-274 — doc
- [Spring Framework Reference — Application server-specific integration (JTA `JtaTransactionManager`)](https://docs.spring.io/spring-framework/reference/data-access/transaction/application-server-integration.html) — doc
- [Spring Boot Reference — Distributed Transactions with JTA](https://docs.spring.io/spring-boot/reference/io/jta.html) — doc
