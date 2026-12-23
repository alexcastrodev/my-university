---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Deal with the test that passes and fails without anyone changing the code. Almost all cases come from three causes: waiting for a fixed time, a race between threads, and depending on the order of the tests. Each one has a known fix, and "run it again" is not one of them.

## Use Cases

- The pipeline fails, someone runs it again, and it passes.
- A test passes alone and fails together with the others.
- Deciding whether an unstable test should be fixed, isolated or deleted.

## Deep Dive

### Where they come from

Luo et al. studied 201 commits that fix flaky tests in 51 open source projects, and classified 161 of them:

| Cause | Part |
|---|---|
| waiting for something asynchronous | 45% |
| concurrency | 20% |
| dependence on the order of the tests | 12% |

Two more findings change the way of dealing with them:

- **78% are already flaky the first time they are written.** The best moment to find one is in the review, running the new test many times.
- **24% of the fixes changed the code under test, and 94% of these fixed a real bug.** Disabling the test can hide a defect in the product.

### Cause 1: a fixed wait

```java
// sends an e-mail in another thread, which takes from 20 to 60 ms
var done = service.send();
Thread.sleep(50);
assertTrue(done.get());
```

In 100 repetitions, 17 failed. Increasing it to 500 ms reduces the failures and slows down every execution. Wait for the **condition**, not for the time:

```java
await().atMost(Duration.ofSeconds(5)).untilTrue(done);   // Awaitility
```

100 repetitions, 0 failures. The limit of 5 seconds is only used when something is really broken.

### Cause 2: a race

The code or the test shares data between threads without protection. Do not use repetition to investigate. A tool that controls the order finds the sequence and shows it (see `testing-concurrent-code-with-lincheck`).

### Cause 3: the order of the tests

```java
class OrderTest {
    static final List<String> cart = new ArrayList<>();   // shared by all

    @Test void startsEmpty() { assertTrue(cart.isEmpty()); }
    @Test void adds()        { cart.add("book"); assertEquals(1, cart.size()); }
    @Test void totals()      { assertEquals(0, cart.stream().mapToInt(String::length).sum()); }
}
```

In the default order of JUnit, everything passes, every day. In random order, it failed in 3 of 6 seeds. To expose this kind of problem before someone else does:

```properties
# src/test/resources/junit-platform.properties
junit.jupiter.testmethod.order.default=org.junit.jupiter.api.MethodOrderer$Random
```

To be able to repeat an order, choose the seed in the pipeline and print it: `-Djunit.jupiter.execution.order.random.seed=$BUILD_NUMBER`. If you do not choose it, JUnit only records it in the log at the `CONFIG` level, which is usually off. The fix is to remove the `static`, or to clean the state in `@BeforeEach`. The same is true of a database: each test creates the data it needs.

### Other causes

- **Clock**: the test fails at midnight, at the end of the month, or in another time zone. Inject a `Clock` and use `Clock.fixed(...)`.
- **Network**: a call to a real service. Replace it with a local server.
- **Fixed port**: two pipelines on the same machine. Use port 0 and ask which one was chosen.
- **Order of a `HashMap` or of a `SELECT` without `ORDER BY`**: compare without order, or define it.

### Find them on purpose

```java
@RepeatedTest(100)
void newTest() { ... }
```

Do this with each new asynchronous test, before the merge. It is cheap: the 100 repetitions above take a few seconds.

### Automatic repetition: with care

```
mvn test -Dsurefire.rerunFailingTestsCount=5
Tests run: 100, Failures: 0, Errors: 0, Skipped: 0, Flakes: 32
BUILD SUCCESS
```

The build is green with 32 unstable executions. Used alone, this option hides the problem. Used together with a report of the `Flakes`, it lets the team work while it fixes them.

### A policy that works

1. The test failed without a change: open a task immediately, with the log and the seed.
2. Take it out of the required pipeline, but keep it running separately (`@Tag("flaky")`).
3. Give a deadline. When it expires, fix it or delete it.
4. When fixing, ask first: **is the defect in the test or in the product?**

## Trade-offs

- **Isolating has a cost.** While the test is out, nobody protects that behavior. Without a deadline, the isolation is forever.
- **Random order fails old suites.** Turn it on class by class.
- **Fewer tests through the interface.** The more pieces a test crosses, the more reasons it has to fail without fault (see `test-pyramid-strategy`).

## Documentation Links

- [JUnit User Guide: Test Execution Order](https://docs.junit.org/current/user-guide/#writing-tests-test-execution-order) - doc
- [Awaitility](https://github.com/awaitility/awaitility) - doc
- [Maven Surefire: Rerun Failing Tests](https://maven.apache.org/surefire/maven-surefire-plugin/examples/rerun-failing-tests.html) - doc
- [Luo et al., "An Empirical Analysis of Flaky Tests", FSE 2014](https://doi.org/10.1145/2635868.2635920) - paper
