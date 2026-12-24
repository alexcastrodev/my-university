---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A [normal Spring event](spring-application-events) lives in memory. If the application dies after saving the order and before sending the email, nobody sends it anymore.

Spring Modulith keeps each event in a table, **in the same transaction** as the order. I saved an order, killed the process, and turned it on again:

| Moment | Order | Event in the table |
|---|---|---|
| Process killed | Saved | `PROCESSING` |
| Turned on again | Saved | **`COMPLETED`**, email sent |

This lesson shows how to turn it on, and what to do when a listener fails.

## Use Cases

- Emails, invoices and notices that cannot be lost.
- Integrations with an external service that is sometimes down.
- Having a list of what failed.

## Deep Dive

I ran everything with Spring Boot 4.2, Spring Modulith 2.2 and PostgreSQL 18.

### Turning it on

Add the `spring-modulith-starter-jdbc` dependency, and let it create the table:

```properties
spring.modulith.events.jdbc.schema-initialization.enabled=true
```

In production, prefer to create the table with your migration tool.

### The listener

```java
@Component
class MailListener {
    @ApplicationModuleListener
    void on(OrderPlaced event) { mail.send(event.item()); }
}
```

`@ApplicationModuleListener` joins three things: it runs after the commit, on another thread, and in its own transaction. The listener took 100 ms, and whoever placed the order waited only 47.

### What is kept

| What happened | Order | Status of the event |
|---|---|---|
| Everything worked | Saved | `COMPLETED` |
| The listener failed | Saved | `FAILED` |
| The order failed | Not saved | There is no event |

The last line is important: as everything is in the same transaction, there is never an event of an order that does not exist.

### Trying again

Nobody tries again by itself. You decide when:

```java
@Scheduled(fixedDelay = 60_000)
void retry() {
    failed.resubmit(ResubmissionOptions.defaults());   // failed is a FailedEventPublications
}
```

In my test, the event went from `FAILED` to `COMPLETED`, with 2 attempts.

And what was in the middle when the application died? Only starting it again did **not** solve it: the event remained in `PROCESSING`. You need to ask:

```properties
spring.modulith.events.republish-outstanding-events-on-restart=true
```

### The listener may run twice

If the application dies after sending the email and before marking it, the email goes out again. So the listener needs to accept repetition: keep the id of what was already done. See [idempotency](/system-design/system-design-concepts/idempotency).

## Trade-offs

- **The table grows**: completed events stay in it. Use `spring.modulith.events.completion-mode=delete`, or clean it from time to time.
- **With several copies of the application**: resending when starting makes each copy resend. Prefer the scheduled task, with a lock so that only one runs.
- **Changing the event class**: events that are kept have the old format. Add fields, and avoid removing or renaming.
- **It is the [outbox pattern](/system-design/system-design-concepts/outbox-pattern)**: ready-made, for inside one application. For other services, the event still has to go to a queue.

## Lab

In this lab you get two modules (`publishing` and `notification`) linked by an event, but with a fragile flow: the publishing service does not exist yet and the listener runs inside the publisher's transaction. Your job is to make the integration survive failures. The core idea is to feel that the publishing transaction must never depend on the notification side being up, and that a notification that failed stays recoverable, because Spring Modulith recorded it in the Event Publication Registry.

**The scenario**

`publishing` stores content and publishes `ContentPublished`. `notification` reacts by sending an e-mail through `MailGateway`, which the tests can switch off to simulate an outage.

- `PublishingService`: the entry point, with `publish(String)` still to implement.
- `NotificationListener`: today it uses `@EventListener`, meaning it runs synchronously inside the publishing transaction.
- `MailGateway`: simulates an SMTP server. With `setDown(true)` sending throws `IllegalStateException`.
- `NotificationRecovery`: what an ops endpoint or a `@Scheduled` job would call once the gateway is back.
- `EventPublicationRegistryTest`: reads the `event_publication` table directly and uses Awaitility, because the correct listener is asynchronous.

Note that `spring-modulith-starter-jdbc` is already on the classpath: every publication to a transactional listener is written to `EVENT_PUBLICATION` in the same transaction as the business data and later marked `COMPLETED` or `FAILED`. The test is also not `@Transactional`, because the registry only does its job on a real commit or rollback.

**What you will do, step by step**

1. **Publish in a single transaction (TODO-00).** In `PublishingService.publish(String)`, INSERT into `content` (with a `GeneratedKeyHolder` for the id), publish `ContentPublished(id, title)` and only then apply the late rule: if the title contains "spam", throw `IllegalArgumentException`. Since the registry row is born in the same transaction, a rejected title must leave neither content nor a publication.
2. **Swap the listener (TODO-01).** In `NotificationListener`, replace `@EventListener` with Spring Modulith's default integration listener: asynchronous, after commit, in its own transaction and tracked by the registry. That way a mail outage does not break publishing and the failed delivery stays as `FAILED`.
3. **Resend what failed (TODO-02).** In `NotificationRecovery.retryFailed()`, use `FailedEventPublications` with `ResubmissionOptions.defaults()` to resubmit every `FAILED` publication.

**How you know you are done**

`mvn test` is all green. You can explain the lifecycle of a row in `event_publication` (created at commit, `COMPLETED` if the listener finished, `FAILED` if it threw) and why a rollback leaves neither content nor a publication.

**Optional challenges**

- **TODO-03:** set `spring.modulith.events.completion-mode=delete` and adapt the tests: what does the table look like after a successful delivery? Try `archive` too.
- **TODO-04:** switch the listener to a plain `@TransactionalEventListener`. The tests still pass, because the registry tracks any transactional listener. Log the thread name to see what Modulith's integration listener adds (async and a new transaction).

**Prerequisites:** `@TransactionalEventListener` and transaction phases (the application events lab), Modulith modules and verification (the previous lab) and basic JDBC with `JdbcClient`.

**How to run it:** clone the repository, go into the lab folder and run `mvn test`. At first `publish()` throws `UnsupportedOperationException` and so does `retryFailed()`, so the tests tagged with each TODO number in the `@DisplayName` stay red until you solve them.

## Documentation Links

- [Spring Modulith Reference: Working with Application Events](https://docs.spring.io/spring-modulith/reference/events.html): `@ApplicationModuleListener`, the Event Publication Registry, lifecycle, resubmission, completion modes, externalization.
- [Spring Modulith Reference: Appendix](https://docs.spring.io/spring-modulith/reference/appendix.html): registry DDL per database and all `spring.modulith.events.*` properties.
- [Spring Modulith Javadoc: FailedEventPublications](https://docs.spring.io/spring-modulith/docs/current/api/org/springframework/modulith/events/FailedEventPublications.html): resubmission API added in 2.0.
- [Oliver Drotbohm: Spring Modulith 2.0 GA](https://spring.io/blog/2025/11/21/spring-modulith-2-0-ga-1-4-5-and-1-3-11-released/): release notes for the publication lifecycle and staleness monitor.
- [Spring Modulith 2.1 GA release notes](https://spring.io/blog/2026/06/11/spring-modulith-2-1-ga-2-0-7-and-1-4-12-released/): outbox-backed externalization (Namastack, JobRunr) and events seen from all threads in tests.
- [Dan Vega: Introduction to Spring Modulith, Modular Monoliths in Spring Boot (video)](https://www.youtube.com/watch?v=xHlDyKVyvig): breaking a cycle with events and making them durable with the registry.
