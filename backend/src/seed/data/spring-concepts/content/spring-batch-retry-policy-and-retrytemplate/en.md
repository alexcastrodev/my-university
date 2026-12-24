---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Some errors disappear by themselves: a network that failed for a second, a server that was restarting. Trying again solves them. Since version 7, Spring Framework has this ready, without the Spring Retry library. This lesson shows the three ways to use it and where each one fits.

## Use Cases

- Call the API of a partner that sometimes does not answer.
- Try a method of a service again, without writing a loop.
- Know how many times the attempts happened.

## Deep Dive

I tested everything with Spring Batch 6.1 and Spring Framework 7.1.

### The policy

```java
RetryPolicy policy = RetryPolicy.builder()
    .maxRetries(3)
    .delay(Duration.ofMillis(100))
    .multiplier(2)
    .jitter(Duration.ofMillis(20))
    .includes(ResourceAccessException.class)
    .build();
```

- **`maxRetries(3)`** means 3 **new** attempts: 4 calls in total. In Spring Retry, `maxAttempts(3)` was 3 in total.
- **`multiplier(2)`** doubles the wait: 100, 200 and 400 ms.
- **`jitter`** varies the wait a little. Without it, 50 processes that failed together try again together.
- **`includes`** says which errors deserve a new attempt. Without it, all of them do, even a wrong format.

The class is in `org.springframework.core.retry`.

### 1. Any piece of code: `RetryTemplate`

```java
RetryTemplate retry = new RetryTemplate(policy);

List<Discount> discounts = retry.execute(() -> partner.findDiscounts());
```

I tested it with a call that always fails: 4 calls in 750 ms, and at the end a `RetryException`. The original error is in `getCause()`.

### 2. A method: `@Retryable`

```java
@Service
class DiscountService {

  @Retryable(maxRetries = 3, delay = 100, multiplier = 2, jitter = 20,
      includes = ResourceAccessException.class)
  List<Discount> findDiscounts() {
    return restClient.get().uri("/discounts").retrieve()
        .body(new ParameterizedTypeReference<>() {});
  }
}
```

Put `@EnableResilientMethods` in a configuration class. Without it, the annotation does nothing.

- **A call inside the same class does not try again.** I tested `this.findDiscounts()`: a single call, and the error went up. Spring only sees calls that come from another object.
- **With `@Transactional` in the same method, each attempt has its own transaction.** I tested it on PostgreSQL with a duplicate key in the first two attempts: the third one wrote normally.

### 3. Items of a step

In a step, use `.faultTolerant().retryPolicy(policy)`. Here there is an important difference: **the new attempt happens in the same transaction of the chunk.** On PostgreSQL, a database error cannot be solved in this way. See `spring-batch-fault-tolerant-step-configuration`.

Since version 6, reading is also tried again. The books say that it is not. I tested a reader that failed once, and the step finished as `COMPLETED`.

### Know that it happened

```java
.retryListener(new RetryListener() {
  @Override
  public void beforeRetry(RetryPolicy policy, Retryable<?> operation) {
    log.warn("trying again: {}", operation.getName());
  }
})
```

Without this record, a service that fails 3 times in every call looks healthy, only slow.

### Which one to choose

| Situation | Use |
|---|---|
| call to an external service | `@Retryable` in the method that calls |
| a block inside a tasklet | `RetryTemplate` |
| database error in a chunk | writer with `NESTED`, or restart the job |

## Trade-offs

- **Only repeat what can be repeated.** If the server charged the card and the answer was lost, the new attempt charges again. Send an identifier that the other side recognizes.
- **The wait holds the transaction in a step.** With 1 second of wait, which is the default, the locks of the database stay for 1 more second.
- **Attempts multiply.** If the HTTP client tries 3 times and your method tries 4, the server receives 12 calls. Choose only one place.
- **If the service is down for hours, trying again does not help.** Let the job fail and restart it later.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 8, "Implementing bulletproof jobs", section 8.3, "Retrying on error", p. 234-242 — doc
- [Spring Batch Reference — Retry (6.0: now uses Spring Framework core retry)](https://docs.spring.io/spring-batch/reference/retry.html) — doc
- [Spring Framework Reference — Resilience Features (@Retryable, RetryTemplate, RetryPolicy)](https://docs.spring.io/spring-framework/reference/core/resilience.html) — doc
- [Spring Framework API — org.springframework.core.retry.RetryPolicy](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/core/retry/RetryPolicy.html) — doc
- [Spring Retry project (org.springframework.retry)](https://github.com/spring-projects/spring-retry) — doc
- [Spring Batch 6.0 Migration Guide (deprecated FaultTolerantStepBuilder / batch: namespace)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
