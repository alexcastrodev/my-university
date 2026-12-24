---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`@SpringBootTest` starts the whole application, even to test a small part. With [Spring Modulith](spring-modulith-application-modules-and-verification), you start **only one module**:

```java
package shop.orders;                       // the package says which module to start

@ApplicationModuleTest
class OrdersModuleTests {

    @Autowired OrderService orders;

    @Test
    void publishes(AssertablePublishedEvents events) {
        orders.place("book");

        assertThat(events)
            .contains(OrderPlaced.class)
            .matchingValue(OrderPlaced::item, "book");
    }
}
```

In this test, the listener of the `mail` module did not even exist.

This lesson shows three things: testing one module, waiting for something asynchronous, and generating documentation from the code.

## Use Cases

- Tests of a large application that take long to start.
- Testing whether an event was published, and whether whoever listens reacts.
- Having a diagram that never gets old.

## Deep Dive

I ran everything with Spring Boot 4.2 and Spring Modulith 2.2. You need the `spring-modulith-starter-test` dependency.

### If the module needs another

The test does not start: a bean is missing. There are two ways out:

```java
@ApplicationModuleTest
class ReportModuleTests {
    @MockitoBean OrderService orders;      // from the other module
}
```

| Way | When |
|---|---|
| `@MockitoBean` | You want to test only this module |
| `@ApplicationModuleTest(mode = BootstrapMode.DIRECT_DEPENDENCIES)` | You want the real ones together |

With `DIRECT_DEPENDENCIES`, only the modules whose beans you inject go up. In my test, a module that only **listens** to an event of the other started alone.

If you need 5 mocks to start a module, it is a sign that it depends too much on the others.

### Waiting without `Thread.sleep`

The listener runs on another thread. How long to wait? Too little, and the test fails sometimes. Too much, and it gets slow. `Scenario` waits only as long as necessary:

```java
@Test
void waitsForTheEvent(Scenario scenario) {
    scenario.stimulate(() -> orders.place("pen"))
        .andWaitForEventOfType(OrderPlaced.class)
        .matching(event -> event.item().equals("pen"))
        .toArrive();
}
```

It took 108 ms. And to test whoever **listens**, you publish the event yourself, without needing the other module:

```java
@Test
void sendsMail(Scenario scenario) {
    scenario.publish(new OrderPlaced(42, "cup"))
        .andWaitForStateChange(() -> mailbox.contains("cup"))
        .andVerify(sent -> assertThat(sent).isTrue());
}
```

`mailbox` here is a fake mail service of the test. For an event, use `andWaitForEventOfType`. For the effect on something, use `andWaitForStateChange`.

### Documentation from the code

```java
@Test
void writesDocumentation() {
    new Documenter(ApplicationModules.of(App.class)).writeDocumentation();
}
```

It creates files in `target/spring-modulith-docs`:

| File | Has |
|---|---|
| `components.puml` | The diagram with all the modules |
| `module-orders.puml` | The diagram of one module |
| `module-orders.adoc` | A table with its services and events |

The diagram showed that `Mail` "listens to" `Orders`. As it comes from the code, it is always right.

### If your test stopped compiling

In version 2.2 this form was removed:

```java
// up to 2.1
.matching(OrderPlaced::item, "book")
// from 2.2 on
.matchingValue(OrderPlaced::item, "book")
```

`matchingValue` also exists in 2.1, so you can exchange it before updating.

## Trade-offs

- **It does not replace a complete test**: have a few with `@SpringBootTest`, to see all the modules together.
- **The test also checks the structure**: if the modules are badly organized, it fails before running. This is good, but the message can surprise.
- **The database continues to be necessary**: if the module saves data, use [Testcontainers](spring-boot-test-slices-testcontainers-and-service-connection).
- **The diagrams are in PlantUML**: you need something that draws them, such as a plugin of the IDE.

## Lab

In this lab the application is already finished and correct: the tests are what you write. You get four test classes whose methods only call `fail("TODO-NN: not implemented yet")`. Your job is to test one module at a time instead of the whole application, assert on the events a module publishes and consumes, and generate architecture documentation straight from the code. The core idea is to feel that `@ApplicationModuleTest` starts only one module, and that this changes what you need to simulate.

**The scenario**

Two modules in `com.kurz.moduletests`.

- `publishing`: `PublishingService.publish(title)` stores a row and publishes `ContentPublished`, and `ContentCatalog` is the read API (it uses `JdbcClient`).
- `notification`: `NotificationListener` (an `@ApplicationModuleListener`) reacts to `ContentPublished` and publishes `NotificationSent` with 2 recipients, and `DigestService` uses `ContentCatalog`, a bean from the other module.
- `PublishingModuleTests` and `NotificationModuleTests`: each sits in its module's package and uses `@ApplicationModuleTest`, which starts only that module (`STANDALONE` mode).
- `ModularityTests`: already has `verify()` and a documentation test to complete.

Note that `NotificationModuleTests` does not even start the context at first: `DigestService` needs `ContentCatalog`, which lives in `publishing`, and that module is not started.

**What you will do, step by step**

1. **Assert the published event (TODO-00).** In `PublishingModuleTests`, call `publishing.publish("Modular monoliths")` and use the injected `AssertablePublishedEvents` to check that a `ContentPublished` with that title was published (`assertThat(events).contains(...).matchingValue(ContentPublished::title, ...)`).
2. **Prove it is a slice (TODO-01).** Check that the context has exactly one `PublishingService` and does not contain the notification module's `digestService` and `notificationListener` beans.
3. **Make the notification context start (TODO-02, first part).** Run the class as it is, read why the context does not start and fix it without booting `publishing`, replacing the missing bean with a mock via a `@MockitoBean` field.
4. **Use `Scenario` (TODO-02).** With the injected `Scenario`, publish a `ContentPublished(42, "Modular monoliths")`, wait for a `NotificationSent` whose title matches and verify it reports 2 recipients. The listener is asynchronous, and `Scenario` does the waiting for you, with no `Thread.sleep`.
5. **Test the digest with the stubbed catalog (TODO-03).** Make the mock's `recentTitles(3)` return `List.of("C", "B", "A")` and assert that `weeklyDigest()` is `"This week: C, B, A"`.
6. **Generate the documentation (TODO-04).** In `ModularityTests`, use `new Documenter(modules).writeDocumentation()`, run it once, look inside `target/spring-modulith-docs` and assert that `components.puml`, one `module-<name>.puml` and one `module-<name>.adoc` per module, and `all-docs.adoc` exist.

**How you know you are done**

`mvn test` is all green. You can explain why a module test needs neither the database nor the other module, what the mock replaces and that `Scenario` swaps the `sleep` for an event-driven wait.

**Optional challenges**

- **TODO-05:** remove the mock and use `@ApplicationModuleTest(mode = BootstrapMode.DIRECT_DEPENDENCIES)`. Which beans are in the context now, and what does that cost when `publishing` needs a database?
- **TODO-06:** open `target/spring-modulith-docs/module-notification.adoc`, find the "Bean references" and "Events listened to" rows and render `components.puml` in any PlantUML viewer.

**Prerequisites:** modules and `verify()` (the application modules lab), `@ApplicationModuleListener` (the events and publication registry lab), JUnit 5, AssertJ and basic Mockito.

**How to run it:** clone the repository, go into the lab folder and run `mvn test`. Each test to complete fails with `TODO-NN: not implemented yet` until you write it, and `NotificationModuleTests` fails right at context startup.

## Documentation Links

- [Spring Modulith Reference: Integration Testing Application Modules](https://docs.spring.io/spring-modulith/reference/testing.html): `@ApplicationModuleTest`, bootstrap modes, `PublishedEvents`, `Scenario`, change-aware test execution.
- [Spring Modulith Reference: Documenting Application Modules](https://docs.spring.io/spring-modulith/reference/documentation.html): `Documenter`, C4 and UML diagrams, the Application Module Canvas.
- [Spring Modulith Reference: Production-ready Features](https://docs.spring.io/spring-modulith/reference/production-ready.html): the actuator endpoint and observability.
- [Spring Modulith Reference: Moments](https://docs.spring.io/spring-modulith/reference/moments.html): passage-of-time events and the `TimeMachine`.
- [Spring Modulith 2.1 GA release notes](https://spring.io/blog/2026/06/11/spring-modulith-2-1-ga-2-0-7-and-1-4-12-released/): module tests combined with Boot slices, events seen from all threads.
