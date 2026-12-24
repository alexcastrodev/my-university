---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

**Java Flight Recorder** (JFR) is like the black box of an aeroplane: it comes inside Java, and records what happens while the application works. I asked it which methods used the most CPU in a small test shop:

```text
Method                                                          Samples Percent
--------------------------------------------------------------- ------- -------
Shop.tax(long)                                                      113  66.86%
jdk.internal.util.DecimalDigits.uncheckedGetCharsLatin1(...)         48  28.40%
```

Two thirds of the time is in the calculation of the tax. The second is the conversion of numbers into text, when building the receipt.

This lesson shows how to get to this answer in your application.

## Use Cases

- The CPU is high in production, and it does not happen on your machine.
- Discovering what caused a slowness that lasted 2 minutes.
- Measuring something of the business, such as how long each purchase takes.

## Deep Dive

I ran everything with Java 25.

### Recording

```bash
# from the start of the application
java -XX:StartFlightRecording:filename=app.jfr -jar app.jar

# in one that is already running
jcmd <pid> JFR.start duration=60s filename=/tmp/app.jfr
```

You do not need to restart or to install anything.

### Reading in the terminal

```bash
jfr view hot-methods app.jfr
```

| View | Answers |
|---|---|
| `hot-methods` | Where the CPU goes |
| `gc-pauses` | How long the collector stopped the application |
| `allocation-by-site` | Who creates the most objects |

In my test, `gc-pauses` showed 32 pauses, 33 ms in total. To look at graphs, open the file in the **JDK Mission Control** program.

### How much it costs

I ran the test 3 times with it and 3 without:

| | Middle time |
|---|---|
| Without JFR | 1,060 ms |
| With JFR | 1,107 ms |

About 4%, in an extreme case: the test itself recorded 60,000 events of its own in this second. The documentation talks about less than 1% with the default configuration, in common applications.

### Always recording

As it costs little, you can leave it on. It keeps only the most recent part, and you save it when something happens:

```bash
java -XX:StartFlightRecording:maxage=30m,maxsize=200m -jar app.jar

jcmd <pid> JFR.dump filename=/tmp/problem.jfr
```

It is the best use of it: when somebody warns about the slowness, the data is already there.

### Your own events

```java
@Name("shop.Checkout")
class Checkout extends jdk.jfr.Event {
    int items;
}

var event = new Checkout();
event.begin();
processOrder(order);
event.items = order.size();
event.commit();
```

```bash
jfr view shop.Checkout app.jfr
```

Each purchase appears with its time and number of items, beside the pauses of the collector. When the event is not being recorded, it costs almost nothing.

### Timing a method, without changing the code

New in Java 25:

```bash
java '-XX:StartFlightRecording:filename=app.jfr,method-timing=Shop::receipt' -jar app.jar
jfr view method-timing app.jfr
```

It answered: 7,000 calls, average of 0.013 ms, and the slowest with 3.8 ms.

## Trade-offs

- **It takes samples**: it looks at the threads from time to time. A quick recording may miss a method that is rarely used. Record for at least one minute, under load.
- **The file has private data**: system properties and environment variables go in it, which may include passwords. Be careful with whom you share it.
- **It sees one application**: to follow a request through several services, use tracing.
- **Detailed graphs of the CPU**: for native code and the operating system, see [async-profiler](async-profiler-and-flame-graphs).

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 3 "A Java Performance Toolbox", "Java Flight Recorder", pp. 74-88 — book
- [JDK Flight Recorder documentation — Java SE 25](https://docs.oracle.com/en/java/javase/25/jfapi/index.html) — doc
- [jcmd — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jcmd.html) — doc
- [jfr — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jfr.html) — doc
- [JEP 509: JFR CPU-Time Profiling (Experimental)](https://openjdk.org/jeps/509) - doc
- [JEP 518: JFR Cooperative Sampling](https://openjdk.org/jeps/518) - doc
- [JEP 520: JFR Method Timing & Tracing](https://openjdk.org/jeps/520) - doc
