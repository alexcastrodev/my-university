---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You divided the application into packages: orders, email, stock. A month later, somebody in a hurry uses the repository of orders inside email. Java compiles, because the class is `public`. In a year, everything depends on everything.

**Spring Modulith** makes a test fail in this moment:

```text
- Cycle detected: Slice mail ->
                  Slice orders ->
                  Slice mail
- Module 'mail' depends on non-exposed type
  shop.orders.internal.OrderRepository within module 'orders'!
```

This lesson shows how to organize the modules and how to have this test.

## Use Cases

- A monolith that is getting hard to change.
- Several teams in the same repository.
- Preparing a part to become a separate service one day.

## Deep Dive

I ran everything with Spring Boot 4.2 and Spring Modulith 2.2.

### The rule: each package is a module

```text
shop
├── App.java
├── orders                      module "orders"
│   ├── OrderService.java       others can use it
│   ├── OrderPlaced.java        others can use it
│   └── internal
│       └── OrderRepository.java   forbidden to the others
└── mail                        module "mail"
    └── MailListener.java
```

- Each package directly below the one of the main class is a **module**.
- What is in the **root** of the module, others can use.
- What is in a **package inside it**, such as `internal`, nobody else can use, even if it is `public`.

You do not need any annotation.

### The test

```java
class ModularityTests {
    @Test
    void verifies() {
        ApplicationModules.of(App.class).verify();
    }
}
```

It does not start the application: it only reads the compiled classes. It fails in two cases:

| Problem | Example |
|---|---|
| Using something internal of another | `mail` uses `OrderRepository` |
| Cycle | `mail` uses `orders`, and `orders` uses `mail` |

### How to fix it

- **Something internal**: ask the other module for a method, in a class of its root. `mail` does not need the repository, it needs "how many orders there are".
- **Cycle**: one of the two should not know the other. Exchange the call for an [event](spring-application-events): `orders` announces that an order was placed, and `mail` listens.

### Careful: it only complains once

I called `verify()` twice in the same run, with the structure broken:

```text
call 1: Violations
call 2: ok
```

The library keeps the result after the first time, even when it is bad. In my project, the error appeared in **another** test, which verified first, and `ModularityTests` passed. The build failed anyway, but do not trust one green test: look at the complete result.

### Installing

```xml
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>org.springframework.modulith</groupId>
      <artifactId>spring-modulith-bom</artifactId>
      <version>2.2.0</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>
```

Then add `spring-modulith-starter-core`, and `spring-modulith-starter-test` with the `test` scope. The version follows Spring Boot: 2.1 for 4.1, and 2.2 for 4.2.

## Trade-offs

- **Modules or microservices**: here everything goes up together, in a single process, and a call between modules is a normal method call. You gain the organization without the cost of the network.
- **It is a test, and not a barrier**: whoever ignores the test passes. Put it in the CI.
- **In an old project, many errors appear**: use `detectViolations()` to see the list, and fix it little by little.
- **The database is not checked**: a module can still read the table of another with SQL. Agree with the team that each table has an owner.

## Lab

In this lab you get a package-by-feature Spring Boot monolith that works but has loose boundaries: a cycle between modules and one module reaching into another's internal repository. Your job is to turn it into a modular monolith whose boundaries are checked by a test. The core idea is to feel that Spring Modulith treats each direct subpackage as a module, that a module's base package is its API, and that `verify()` fails when you violate that.

**The scenario**

`com.kurz.contentmod` has two direct subpackages, so Modulith sees two modules: `publishing` and `notification`.

- `publishing`: `PublishingService` (publishes content), `ContentRepository` (in-memory storage), `Content`, `ContentPublished` (the event) and `ContentCatalog` (the read side other modules may use).
- `notification`: `NotificationService` (stores what was sent), `SubscriberRepository` (package-private) and `DigestService`.
- `ModularityTest`: runs `ApplicationModules.of(ContentModApplication.class)` with `verify()` and a few targeted checks, without starting Spring.
- `ContentModApplicationTest`: boots the application and makes sure the refactoring did not change behavior.

Two structural problems: `PublishingService` calls `NotificationService`, which in turn takes a `publishing.Content`, forming a **cycle**; and `DigestService` injects `ContentRepository` directly, which is public and sits in `publishing`'s base package, meaning in the module's API. Run the tests first and read the `Violations` message.

**What you will do, step by step**

1. **Hide the repository (TODO-00).** Move `ContentRepository` into `com.kurz.contentmod.publishing.internal`. It stays `public`, because `PublishingService` still uses it. Notice that `DigestService` still compiles: the error only shows up when you run `ModularityTest`.
2. **Give it a read API (TODO-01).** Implement `ContentCatalog.recentTitles(int)` returning the most recent titles, newest first, and make `DigestService` use it instead of the repository.
3. **Break the cycle with an event (TODO-02).** In `PublishingService`, publish a `ContentPublished` with `ApplicationEventPublisher` instead of calling `NotificationService`, and turn `NotificationService.notifySubscribers` into an `@EventListener` for `ContentPublished`.
4. **Declare the allowed dependencies (TODO-03).** Create `notification/package-info.java` with `@ApplicationModule(allowedDependencies = "publishing")`, so any new dependency of `notification` on another module makes `verify()` fail.

**How you know you are done**

`mvn test` is all green, including `verify()`. You can explain why moving the class into `internal` takes it out of the module's API, why the event removes the cycle and what `@ApplicationModule` now protects.

**Optional challenges**

- **TODO-04:** move `ContentPublished` into `publishing.events`, mark the package with `@NamedInterface("events")` in its own `package-info.java` and change notification's declaration to `allowedDependencies = {"publishing", "publishing :: events"}`. Then remove `"publishing"` from the list and read which types `verify()` now rejects.
- **TODO-05:** add a third module, `analytics`, that counts `ContentPublished` events, and print `ApplicationModules.of(ContentModApplication.class)` to see how Modulith describes it.

**Prerequisites:** Java packages and `public` vs package-private visibility, Spring beans and `ApplicationEventPublisher` (the application events lab), JUnit 5 and AssertJ.

**How to run it:** clone the repository, go into the lab folder and run `mvn test`. The tests tagged with each TODO number in the `@DisplayName` stay red until you solve them, and `verify()` describes each violation in its error message.

## Documentation Links

- [Spring Modulith Reference: Fundamentals](https://docs.spring.io/spring-modulith/reference/fundamentals.html): application modules, API vs internal packages, named interfaces, `@ApplicationModule`, detection strategies.
- [Spring Modulith Reference: Verifying Application Module Structure](https://docs.spring.io/spring-modulith/reference/verification.html): what `verify()` checks and how to customize it.
- [Spring Modulith Reference: Appendix](https://docs.spring.io/spring-modulith/reference/appendix.html): compatibility matrix, configuration properties, artifacts.
- [Spring Modulith examples on GitHub](https://github.com/spring-projects/spring-modulith/tree/main/spring-modulith-examples): official sample applications.
- [Dan Vega: Introduction to Spring Modulith, Modular Monoliths in Spring Boot (video)](https://www.youtube.com/watch?v=xHlDyKVyvig): step by step from a package-by-feature monolith to verified modules.
- [danvega/contentmod on GitHub](https://github.com/danvega/contentmod): the video's code, one branch per step.
