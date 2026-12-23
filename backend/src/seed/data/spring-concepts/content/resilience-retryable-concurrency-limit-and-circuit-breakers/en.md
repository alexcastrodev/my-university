---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Retrying a failed call is the first idea everybody has, and it can be what prevents a system from recovering. In 2021 Bronson and colleagues described **metastable failures**: a small problem starts the overload, and something in the system itself keeps it going after the problem is over. Their first example is the retry. A database takes up to 300 queries per second and receives 280. A 10-second network failure accumulates requests, the latency goes up, each request is repeated, and the load becomes 560. The network came back, and the database does not.

Spring Framework 7 brings retry and concurrency limiting into the core, with `@Retryable` and `@ConcurrencyLimit`. The circuit breaker still comes from a library, such as Resilience4j. This concept shows how the three fit together, and how to retry without causing the problem above. The measurements are from Spring Boot 4.2.1 and Resilience4j 2.4.0. For the theory of the patterns, see `circuit-breakers-and-bulkheads` in the system design track.

## Use Cases

- **Short failures**: a dropped connection, an instance being replaced, an optimistic lock conflict.
- **Protecting a slow dependency** from receiving more calls than it can take.
- **Failing fast** when a service is down, instead of holding threads until the timeout.
- **Answering with something reasonable**, such as the last known value.

## Deep Dive

### Timeout first

None of what follows works without a time limit. With no timeout, a call that hangs is not a failure: there is nothing to retry and nothing to count. Set connection and read timeouts in every client, before the first `@Retryable`.

### @Retryable

```java
@EnableResilientMethods
@SpringBootApplication
class Application {}

@Service
class RatesClient {
    @Retryable(
        includes = { ResourceAccessException.class, HttpServerErrorException.class },
        maxRetries = 3, delay = 100, multiplier = 2, jitter = 20)
    public Rate current(String currency) { ... }
}
```

With no attributes, a method that always fails showed the default behavior:

```
calls=4  3012ms
```

It is 1 call plus 3 retries, with 1 second between them. In a web request, 3 seconds of waiting is almost always too much, so set the values.

- **`delay`, `multiplier`**: the interval grows on each attempt (100, 200, 400 ms).
- **`jitter`**: random variation, so that clients that failed together do not come back together.
- **`includes`, `excludes`**: which exceptions deserve another attempt. By default, all. With `excludes = IllegalArgumentException.class`, an invalid argument made only 1 call.

It is applied by a proxy, so a call through `this` is not retried. To retry a block of code, without a proxy, there is `RetryTemplate`.

### What must not be retried

- **Client errors** (400, 401, 404, 422). The answer will be the same.
- **Operations that are not idempotent.** A timeout does not mean the operation was not done. If the payment was charged and the answer was lost, the retry charges again. Send an idempotency key, the same one on all attempts, and only then retry.
- **When the other side asked for time.** On a 429 or 503 with `Retry-After`, respect the interval.

### Retries multiply

Service A calls B, which calls C, and each one retries 3 times. With C down:

```
calls to the last service=64
```

It is 4 × 4 × 4, for **one** user request. Choose one layer to retry, usually the one closest to the failure or the one closest to the user, and let the others only pass the error on.

### @ConcurrencyLimit

```java
@ConcurrencyLimit(3)
public Report generate(long id) { ... }
```

20 simultaneous threads, peak of 3 inside the method. The others wait. It is useful with virtual threads: with them, the size of the thread pool stops being an accidental limit, and nothing prevents 10,000 requests from reaching the same dependency at once.

The limit is per instance of the application. With 5 instances, the dependency receives up to 15.

### Circuit breaker

It counts failures, and when there are too many, it stops calling for a while. The dependency:

```xml
<dependency>
    <groupId>io.github.resilience4j</groupId>
    <artifactId>resilience4j-spring-boot4</artifactId>
    <version>2.4.0</version>
</dependency>
```

```properties
resilience4j.circuitbreaker.configs.default.sliding-window-size=10
resilience4j.circuitbreaker.configs.default.minimum-number-of-calls=5
resilience4j.circuitbreaker.configs.default.failure-rate-threshold=50
resilience4j.circuitbreaker.configs.default.wait-duration-in-open-state=1s
resilience4j.circuitbreaker.configs.default.permitted-number-of-calls-in-half-open-state=3
```

```java
@CircuitBreaker(name = "rates", fallbackMethod = "lastKnown")
public String current() { ... }

String lastKnown(CallNotPermittedException e) { return cachedRate; }
```

A service that takes 200 ms to fail, called in sequence:

| Call | Time | State afterwards |
|---|---|---|
| 1 to 4 | about 210 ms, error | `CLOSED` |
| 5 | 207 ms, error | `OPEN` |
| 6 and 7 | **0 to 1 ms**, `CallNotPermittedException` | `OPEN` |
| 8 and 9, 1 s later, service back | 0 to 3 ms, success | `HALF_OPEN` |
| 10 | success | `CLOSED` |

In calls 6 and 7 the remote service was not touched. That is the gain on both sides: the caller does not wait, and whoever is recovering gets a break. In the paper's terms, the circuit breaker removes the effect that sustains the failure.

The fallback method has the same signature plus the exception. Declare the most specific one you can: with `Exception`, a bug of yours is also answered with the old value, and nobody finds out.

### Retry and circuit breaker together

With `@Retryable` on the outside and `@CircuitBreaker` on the inside, each attempt counts for the breaker:

```
882ms  timeout                      CLOSED  remote=4
246ms  CallNotPermittedException    OPEN    remote=5
 34ms  CallNotPermittedException    OPEN    remote=5
```

In the third call the remote was not touched, but the retry insisted against an open circuit, and that is where the 34 ms come from. With a delay of 1 second it would be 3 seconds wasted. Exclude that exception from the retry:

```java
@Retryable(excludes = CallNotPermittedException.class, delay = 100)
@CircuitBreaker(name = "rates")
```

## Trade-offs

- **A retry spends someone else's capacity.** Use few (1 to 3), with a growing interval and jitter. If the dependency is overloaded, retrying makes it worse.
- **The circuit breaker needs traffic.** With few calls per minute, the window takes long to fill and it opens late. In that case, a short timeout does more.
- **One breaker for each dependency.** Sharing one between two services makes the failure of one block the other.
- **The fallback is a product decision.** Showing yesterday's rate may be fine in a report and unacceptable in a purchase. Ask, and make it visible to the user.
- **Test the failure.** All of this only runs on the bad day. A test that makes the dependency fail is the only way to know the configuration is right:
  ```java
  assertThat(circuitBreakers.circuitBreaker("rates").getState()).isEqualTo(State.OPEN);
  ```
- **Watch the numbers.** Without a metric of retries and of the breaker's state, a degraded dependency passes for normal.

## Documentation Links

- [Metastable Failures in Distributed Systems (Bronson et al., HotOS 2021)](https://doi.org/10.1145/3458336.3465286) - paper
- [Spring Framework Reference: Resilience Features](https://docs.spring.io/spring-framework/reference/core/resilience.html) - doc
- [Resilience4j: CircuitBreaker](https://resilience4j.readme.io/docs/circuitbreaker) - doc
- [Timeouts, retries, and backoff with jitter (Amazon Builders' Library)](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) - doc
- [Addressing Cascading Failures (Google SRE Book)](https://sre.google/sre-book/addressing-cascading-failures/) - doc
