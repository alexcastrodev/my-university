---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Most tests check what happens when everything goes right. The code that runs when something fails is written in a hurry, almost never executed, and called for the first time in production, on the worst day.

In 2014, researchers studied 198 real failures of Cassandra, HBase, HDFS, MapReduce and Redis. Of the catastrophic ones, those that brought down everything or lost data, **92% came from errors that the software had detected and handled badly**. The error was not a surprise: there was a `catch`, and the `catch` was wrong.

This concept shows a simple technique that finds this type of bug: making each external call fail, one at a time.

## Use Cases

- **Code that changes more than one thing**: reserve, charge, save.
- **Any `catch`** that undoes, tries again or ignores.
- **Calls over the network**: database, queue, another service.
- **After an incident**, to make sure that that failure does not come back.

## Deep Dive

### What the study found

| Of the catastrophic failures | |
|---|---|
| came from wrong handling of an error already signaled | 92% |
| would have appeared by simply testing the error handling code | 58% |
| had a trivial mistake: an empty `catch`, one too broad, or a `TODO` | 35% |

And 77% of all the failures could be reproduced with a unit test. You do not need a cluster to find them.

The three trivial mistakes, to look for in your code today:

1. **The `catch` that is empty** or only logs, when something had to be done.
2. **The `catch (Exception e)` that shuts down everything**, and also catches a small error that nobody foresaw.
3. **The `// TODO: handle this`** that went to production.

### An example that looks right

```java
public void buy(String sku, int cents) {
    stock.reserve(sku);
    try {
        String id = payments.charge(cents);
        orders.save(sku, id);
    } catch (RuntimeException e) {
        stock.release(sku);
        throw e;
    }
}
```

There is a `try`, there is compensation, the exception goes up. It passes the review. The test for the happy path passes, and one that makes the payment fail also passes: the stock is released.

### Making each call fail

Instead of thinking about which failures to test, test **all of them**. An intermediary counts the calls to the dependencies, and throws at number `n`:

```java
static class FailAt implements InvocationHandler {
    final Object target;
    final int failing;
    int calls;

    FailAt(Object target, int failing) { this.target = target; this.failing = failing; }

    public Object invoke(Object proxy, Method m, Object[] args) throws Throwable {
        if (++calls == failing) throw new IllegalStateException("injected at call " + calls + ": " + m.getName());
        return m.invoke(target, args);
    }
}
```

The JDK creates the proxy, with no library. First, a run without failure counts how many calls there are. Then there is one test for each:

```java
static int run(World world, int failing) {
    var handler = new FailAt(world, failing);
    var p = Proxy.newProxyInstance(World.class.getClassLoader(), World.class.getInterfaces(), handler);
    try {
        new Checkout((Stock) p, (Payments) p, (Orders) p).buy("sku", 100);
    } catch (IllegalStateException expected) { }
    return handler.calls;
}

static IntStream everyCall() { return IntStream.rangeClosed(1, run(new World(), 0)); }

@ParameterizedTest
@MethodSource("everyCall")
void survives_a_failure_at_call(int n) {
    var world = new World();
    run(world, n);
    world.check();
}
```

`World` is a simple implementation in memory of the three interfaces, which counts what happened.

### What to check

You do not write an expected result for each failure. You write **what always has to be true**, wherever it breaks:

```java
void check() {
    assertEquals(saved, reserved, "stock reserved without an order");
    assertEquals(saved, charged, "customer charged without an order");
}
```

The happy path has 3 calls, so there are 3 failure tests. The first two passed. The third:

```text
survives_a_failure_at_call[3]
customer charged without an order ==> expected: <0> but was: <1>
```

If saving the order fails, the stock goes back, and **the customer is charged with no order**. The `catch` undid only one of the two things. The correction:

```java
String id = payments.charge(cents);
try {
    orders.save(sku, id);
} catch (RuntimeException e) {
    payments.refund(id);
    throw e;
}
```

With it, all pass. And when someone adds a fourth call to the method next month, the fourth test appears by itself.

### And if the refund fails?

This technique injects **one** failure per run. If saving fails and the refund does too, the customer continues to be charged, and no test above shows it.

No `catch` solves this one, because the process may even be shut down between the two lines. The solution is a different design: record the intention before charging, use an idempotency key in the payment, and have a job that finishes what was left in the middle. See `transactional-outbox-inbox-and-idempotent-consumers` and `outbox-pattern`. The test served to show where the design ends.

### Not every failure is an exception

The most difficult one is when the call **worked and the answer was lost**: the payment was made, and you received a timeout. To simulate it, throw *after* calling the real one:

```java
Object result = m.invoke(target, args);
if (++calls == failing) throw new IllegalStateException("answer lost");
return result;
```

I ran it against the **corrected** version, and all three failed:

| Lost answer | What was left |
|---|---|
| `reserve` | stock reserved with no order |
| `charge` | customer charged, and the `catch` does not have the `id` to refund |
| `save` | the order **exists**, and the stock and the money were given back |

In the last one, the compensation itself caused the damage. It is the same design conclusion, reached by changing the order of two lines.

## Trade-offs

- **It needs dependencies behind interfaces.** Code that creates its own connection does not let you put anything in the middle.
- **The number of tests grows with the calls.** It is fast in memory. With a real database, choose the important points.
- **It does not cover concurrency.** Failures that depend on the order of threads or servers need other tools: see `deterministic-simulation-testing`.
- **Line coverage deceives here.** Executing the `catch` is not enough: in the example it ran in the third test, and was wrong. What finds it is the check.
- **It is not chaos engineering.** That one tests the entire system, running, and finds configuration and infrastructure. This one runs in milliseconds, on each commit. Start with this one.

## Documentation Links

- [Yuan et al., "Simple Testing Can Prevent Most Critical Failures" (OSDI 2014)](https://www.usenix.org/conference/osdi14/technical-sessions/presentation/yuan) - doc
- [JUnit User Guide: Parameterized Tests](https://docs.junit.org/current/user-guide/#writing-tests-parameterized-tests) - doc
