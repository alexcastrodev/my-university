---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

When a request takes 3 seconds and goes through five services, "which one was slow?" needs an answer that does not depend on luck. Observability is being able to ask new questions about a running system, with the data it already emits: **metrics** (how much, how many), **traces** (the path of a request) and **logs** (what happened at one point).

The model used today comes from Dapper, which Google described in 2010. Each request gets an identifier, passed from service to service, and each step becomes a **span** with a beginning, an end and a parent. Two of its requirements still guide the tools: low cost, and not depending on every programmer remembering to do something.

This concept sets that up in Spring Boot 4.2.1 with Micrometer and OpenTelemetry, and shows three places where the trace breaks silently.

## Use Cases

- **Finding the slow step** of a request that crosses services.
- **Going from an error in the log** to everything that happened in the same request.
- **Alerting on what users feel**: the latency of the slowest 1%, the error rate.
- **Comparing before and after** a deploy.

## Deep Dive

### What to add

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-opentelemetry</artifactId>
</dependency>
<dependency>
    <groupId>io.micrometer</groupId>
    <artifactId>micrometer-registry-prometheus</artifactId>
</dependency>
```

```properties
spring.application.name=shop
management.endpoints.web.exposure.include=health,prometheus
management.opentelemetry.tracing.export.otlp.endpoint=http://collector:4318/v1/traces
management.tracing.sampling.probability=0.1
```

**Micrometer** is the API used by the code and by Spring. **OpenTelemetry** is the format and the protocol (OTLP) in which the data leaves. The tool that stores and draws it can be changed without touching the application.

### One request, two services

`shop` calls `stock`. Without a line of tracing code, the collector received:

```
shop   http get /orders/{id}      trace 67e9f930...  span 2a1167d8  parent (none)
shop   http get                   trace 67e9f930...  span 86c12bd1  parent 2a1167d8
stock  http get /stock/{id}       trace 67e9f930...  span ...       parent 86c12bd1
```

The identifier travels in an HTTP header, `traceparent`. And it appears in the logs of both:

```
[shop]  [67e9f93053f35a82304bbf56ce2a4aff-2a1167d8d05e1429] order 7
[stock] [67e9f93053f35a82304bbf56ce2a4aff-036dcae6af615e44] stock 7
```

Searching for that number in the log tool shows the entire request, in all services.

### Break 1: the client created by hand

```java
RestClient ok  = builder.build();       // RestClient.Builder, injected by Spring
RestClient bad = RestClient.create();   // nobody instruments it
```

With the second, `stock` received the call without the header and started a **new** trace, `dd1c63a6...`. The two halves exist, and nothing connects them. No error, no warning. Always inject the builder.

### Break 2: another thread

```
[7335decdf042479de03580c32f2b11a8-e5d416e59cf51dde] before
[                                                 ] in another thread
```

The context is in a `ThreadLocal`, and `CompletableFuture.runAsync` uses a thread that knows nothing about it. For `@Async`, a bean solves it:

```java
@Bean
ContextPropagatingTaskDecorator taskDecorator() {
    return new ContextPropagatingTaskDecorator();
}
```

With it, the line written by the `@Async` method had the same identifier. For your own code with executors, wrap the executor with `ContextExecutorService`.

### Break 3: the annotation that did nothing

```java
@Observed(name = "pricing.calculate")
public int price(int id) { ... }
```

Creates a span and a metric for a method, and is useful for steps that are not HTTP. In the first run, no span appeared, and no error either. Two things were needed:

```properties
management.observations.annotations.enabled=true
```

and `spring-boot-starter-aspectj`, because the annotation is applied by an aspect. Then came the span `Pricing#price`. It is subject to the usual rule: a call via `this` does not go through the proxy.

### Sampling

Storing every trace is expensive. Spring's default is 10% (`0.1`). In the Dapper paper, one in 1,024 was enough for the high volume services, because a problem that matters repeats itself.

The decision is made at the start and applies to the entire request, so the services agree. The disadvantage is that a rare error may be among those discarded. An OpenTelemetry collector can decide at the end (**tail sampling**), keeping all the ones with errors or that were slow.

### Metrics: averages lie

An endpoint answers in less than 1 ms, except for 1% of the requests, which take 1 second:

| Measure | Value |
|---|---|
| average | 10.8 ms |
| median (p50) | under 1 ms |
| p99.5 | about 1 s |

The average describes no request that existed. Ask for the histogram, and calculate percentiles in the monitoring tool:

```properties
management.metrics.distribution.percentiles-histogram.http.server.requests=true
```

It cost 69 series for one endpoint. Turn it on for what has an alert or a target.

### Cardinality: the tag that brings down the monitoring

```java
meters.counter("orders.created", "user", userId).increment();   // do not do this
```

Each different combination of tags is a new time series, kept in memory in the application and in Prometheus.

| | Series | Page size |
|---|---|---|
| before | 382 | 67 KB |
| after 10,000 users | **10,526** | 386 KB |

A tag must have few possible values: status, payment type, country. What is unique (user, order) goes in the trace or the log. This is why Spring records `/orders/{id}`, and not `/orders/7`.

### When the collector goes down

With the collector stopped, the request answered 200 in 6 ms. Sending is done in the background, and the spans are lost. That is the right behavior: observability must not take down what it observes. But also monitor the collector, or you will only notice the day you need it.

## Trade-offs

- **Each signal answers one type of question.** A metric is cheap and tells you *that* something is wrong. A trace tells you *where*. A log tells you *why*. Start with metrics and with the trace identifier in the logs.
- **Automatic or manual.** The automatic part covers HTTP, the database and messaging. Manual spans are for business steps. With one per method, the trace becomes impossible to read.
- **Personal data leaks easily** to attributes and logs, in tools that many people access. Decide what may go in, and do not record request bodies.
- **The actuator endpoints are not public.** Expose only the necessary ones, on another port or behind authentication:
  ```properties
  management.server.port=9090
  ```
- **A dashboard nobody looks at is a cost.** Start with few alerts, about symptoms (errors, latency), and not about each cause.

## Documentation Links

- [Dapper, a Large-Scale Distributed Systems Tracing Infrastructure (Sigelman et al., Google, 2010)](https://research.google/pubs/dapper-a-large-scale-distributed-systems-tracing-infrastructure/) - paper
- [Spring Boot Reference: Observability](https://docs.spring.io/spring-boot/reference/actuator/observability.html) - doc
- [Spring Boot Reference: Tracing](https://docs.spring.io/spring-boot/reference/actuator/tracing.html) - doc
- [Spring Boot Reference: Metrics](https://docs.spring.io/spring-boot/reference/actuator/metrics.html) - doc
- [Micrometer: Observation](https://docs.micrometer.io/micrometer/reference/observation.html) - doc
- [Prometheus: Metric and Label Naming](https://prometheus.io/docs/practices/naming/) - doc
