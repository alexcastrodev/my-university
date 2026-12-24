---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

When an order is placed, you need to send an email, update the search, and count it in the reports. If `OrderService` calls everybody, it needs to know everybody. With **events**, it only announces what happened:

```java
public record OrderPlaced(long id, String item) {}

@Service
class OrderService {
    @Transactional
    public void place(String item) {
        long id = repository.save(item);
        events.publishEvent(new OrderPlaced(id, item));   // announces, without knowing who listens
    }
}

@Component
class MailListener {
    @TransactionalEventListener                           // only after the commit
    void on(OrderPlaced event) { mail.send(event.item()); }
}
```

The important choice is the annotation of whoever listens. I published an event in a transaction that later **failed**:

| Annotation | Was it called? |
|---|---|
| `@EventListener` | **Yes**: it would send the email of an order that does not exist |
| `@TransactionalEventListener` | No |

This lesson shows when to use each one, and a trap that makes data disappear.

## Use Cases

- Sending an email or a notification after saving.
- Clearing a cache when something changes.
- Separating modules of the same application.

## Deep Dive

I ran everything with Spring Boot 4.2 and PostgreSQL 18.

### The two annotations

| | `@EventListener` | `@TransactionalEventListener` |
|---|---|---|
| When it runs | Right away, in the middle of the transaction | After the commit |
| If it throws an exception | **Undoes everything**, and whoever called receives the error | It only appears in the log. The order stays saved |
| Good for | Validating and refusing | Email, search, cache |

Both run on the **same thread**. With a listener that took 500 ms, the call took 505 ms. An event is not a queue.

### Without waiting: `@Async`

```java
@Async
@TransactionalEventListener
void on(OrderPlaced event) { mail.send(event.item()); }
```

With `@EnableAsync` in the configuration, it runs on another thread, and whoever placed the order does not wait.

### The trap: saving after the commit

I made a `@TransactionalEventListener` save a record in the database, without anything else:

| | Error | Record in the database |
|---|---|---|
| Saving directly | None | **Does not exist** |
| In a new transaction | None | Exists |

When it runs, the transaction has already ended. Hibernate accepts the object, and nobody sends it to the database. The solution is to open another one:

```java
@TransactionalEventListener
@Transactional(propagation = Propagation.REQUIRES_NEW)    // a new transaction, only for this
void on(OrderPlaced event) {
    repository.save(new Mail(event.item()));
}
```

### Without a transaction, nobody calls

If whoever publishes does not have `@Transactional`, there is no commit to wait for. So the `@TransactionalEventListener` is **ignored**, without an error. If you want it to run in this case, use `fallbackExecution = true`.

### If the application dies

The event only exists in memory. If the application stops between the commit and the email, the email is lost, and nobody knows. If this is not acceptable, keep the event in the database: see [the events of Spring Modulith](spring-modulith-events-and-publication-registry).

## Trade-offs

- **The code gets harder to follow**: whoever reads `place` does not see that an email goes out. Use it between parts that should not know each other, and not for everything.
- **It only works inside one application**: for another service, use a queue, such as [Kafka](spring-kafka-messaging).
- **The order between listeners is not guaranteed**: if one depends on another, maybe they are a single one. There is `@Order`, in the last case.
- **Send ids, and not JPA entities**: outside the transaction, reading an association that was not loaded gives an error.

## Lab

In this lab you get a service that publishes content into an H2 table and announces each publication with an event, plus four listeners that are not yet set up the right way. Your job is to implement the publication and choose the right annotation (and phase) for each listener. The core idea is to feel that `@EventListener` and `@TransactionalEventListener` with each `TransactionPhase` decide what the listener sees when the publisher's transaction commits, rolls back or does not even exist.

**The scenario**

`ContentService` writes rows into the `content` table (with `title` `UNIQUE`) and publishes one `ContentPublished(id, title)` per row. Each listener needs a different relationship with the transaction:

- `TitleValidator`: must be able to veto a publication. If it throws, the INSERT has to be undone. It rejects titles containing "spam".
- `SearchIndexer`: may only index what was really committed.
- `RollbackAlerter`: may only record what had its transaction rolled back.
- `DraftNotifier`: reacts to `DraftSaved`, published by `DraftService`, which runs with no transaction at all.

Note that `publishAll(List)` runs in a single transaction: with `["Intro", "Part 2", "Intro"]`, the duplicate title fails after two events were already published. The tests use that batch to catch listeners that react to work that never happened. The test class is also deliberately not `@Transactional`: each call needs a real transaction, otherwise `AFTER_COMMIT` and `AFTER_ROLLBACK` would only fire at the end of the test method.

**What you will do, step by step**

1. **Implement the publication (TODO-00).** In `ContentService.publish(String)`, make the method transactional, do the INSERT with `jdbc.sql(...).param(...).update(keys, "id")` using a `GeneratedKeyHolder`, publish `ContentPublished(id, title)` through the `ApplicationEventPublisher` and return the id. The event must go out inside the transaction, which is what lets the listeners choose a phase.
2. **Let the validator veto (TODO-01).** Annotate `TitleValidator.on(...)` so it runs on the publisher's thread, inside the still-open transaction, and its exception propagates out of `publishEvent()`.
3. **Index only after commit (TODO-02).** In `SearchIndexer.on(...)`, use a transactional listener on the commit phase. A plain `@EventListener` would index titles from batches that later roll back.
4. **Alert only after rollback (TODO-03).** In `RollbackAlerter.on(...)`, use the rollback phase (hint: `TransactionPhase`).
5. **Make the notifier run without a transaction (TODO-04).** `DraftNotifier` is already a `@TransactionalEventListener`, but it is never called, because `DraftService` publishes with no transaction. Keep it transactional and make it also run when no transaction exists.

**How you know you are done**

`mvn test` is all green. You can explain, for each of the four listeners, why that annotation and that phase, and what would happen in the duplicate batch if `SearchIndexer` were a plain `@EventListener`.

**Optional challenges**

- **TODO-05:** add `@EnableAsync` to the application and `@Async` to `SearchIndexer.on(...)`, and log `Thread.currentThread().getName()` inside it. Which test starts failing, and what would you need (hint: Awaitility) to test an asynchronous listener reliably?

**Prerequisites:** Spring beans and constructor injection, `@Transactional` and what a rollback undoes, and basic JDBC with `JdbcClient`.

**How to run it:** clone the repository, go into the lab folder and run `mvn test`. At first `publish()` throws `UnsupportedOperationException` and the listeners do not have their annotations yet, so the tests tagged with each TODO number in the `@DisplayName` stay red until you solve them.

## Documentation Links

- [Spring Framework Reference: Standard and Custom Events](https://docs.spring.io/spring-framework/reference/core/beans/context-introduction.html#context-functionality-events): `ApplicationEventPublisher`, `@EventListener`, conditions, ordering, async listeners.
- [Spring Framework Reference: Transaction-bound Events](https://docs.spring.io/spring-framework/reference/data-access/transaction/event.html): `@TransactionalEventListener`, phases, `fallbackExecution`.
- [Spring Framework Javadoc: TransactionPhase](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/transaction/event/TransactionPhase.html): the four phases.
- [Spring Framework Reference: Application Events in tests](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/application-events.html): `@RecordApplicationEvents` and `ApplicationEvents`.
- [Spring Modulith Reference: Working with Application Events](https://docs.spring.io/spring-modulith/reference/events.html): how `@ApplicationModuleListener` and the Event Publication Registry build on these rules.
