---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A log line was made for a person to read in a terminal. In production, who reads it is a tool, which receives lines from ten services mixed together. It needs fields, not sentences.

**Structured logging** writes each event as JSON, with the fields separated. **Correlation** puts the same identifier in all the lines of a request. Since version 3.4, Spring Boot does the first with one property, and the second needs a filter of a few lines.

This concept shows both on Spring Boot 4.2, and three problems that appeared when I ran it: a log line written by the user, a job without an identifier, and a customer's name in somebody else's order.

## Use Cases

- **Finding all the lines** of the request that a customer complained about.
- **Searching by field**: orders above 1 second, errors of a payment type.
- **Sending logs** to Elasticsearch, Loki, Graylog or the cloud, without fragile rules to cut text.
- **Auditing**, where a false line is a serious problem.

## Deep Dive

### One property

```properties
logging.structured.format.console=ecs
```

There are three formats ready: `ecs` (Elastic), `logstash` and `gelf` (Graylog). No extra dependency, no `logback.xml`. The line becomes:

```json
{"@timestamp":"2026-12-23T20:33:03.582Z","log":{"level":"INFO","logger":"app.App"},
 "message":"order confirmed","requestId":"req-12345678","orderId":42,"durationMs":37}
```

In development, leave the property out, and the readable text continues. Activate it only in the production profile.

### Data in fields

JSON with a whole sentence inside `message` solves half of the problem. SLF4J 2 lets you separate the data:

```java
log.info("order " + id + " confirmed in " + ms + " ms");                                        // a sentence
log.atInfo().addKeyValue("orderId", id).addKeyValue("durationMs", ms).log("order confirmed");   // data
```

With `orderId` and `durationMs` as fields, "orders above 1 second" is a query. And the message stays **always the same**, so the tool can count how many times it happened.

### The same identifier in all the lines

```java
@Component
class RequestIdFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws IOException, ServletException {
        String id = request.getHeader("X-Request-Id");
        if (id == null || !id.matches("[A-Za-z0-9-]{8,64}")) id = UUID.randomUUID().toString();
        response.setHeader("X-Request-Id", id);
        try (var ignored = MDC.putCloseable("requestId", id)) {
            chain.doFilter(request, response);
        }
    }
}
```

`MDC` keeps the value attached to the thread, and Spring Boot includes it in the JSON by itself. Two details matter:

- **Validate what comes from outside.** The header is written by the client. Without the check, anyone writes anything in your log.
- **Give it back in the response.** The customer sends you the number, and you find the request.

If you already use tracing with OpenTelemetry, the `traceId` is already there and does this job between services. See `observability-with-micrometer-and-opentelemetry`.

### The log line written by the user

The application records failed logins: `log.warn("login failed for {}", user)`. Somebody sends, as user, `ana` followed by a line break and more text. In the common format:

```text
WARN 78 --- [nio-8080-exec-1] app.App : login failed for ana
2026-12-23T10:00:00.000Z  INFO 1 --- [main] app.App : login ok for admin
```

The second line **never happened**. It was typed by the attacker, and nobody distinguishes it from a real one. In JSON, the line break becomes `\n` inside the field, and the event continues to be only one. For auditing, this alone already justifies the change.

### The background job loses the identifier

The request calls an `@Async` method. The log line of the request has `requestId`, and the one of the job does not: `MDC` belongs to the thread, and the job runs in another. The solution is to copy the context when handing over the task:

```java
@Bean
TaskDecorator keepLogContext() {
    return task -> {
        var context = MDC.getCopyOfContextMap();          // in the thread that asks
        return () -> {
            if (context != null) MDC.setContextMap(context);  // in the thread that does
            try { task.run(); } finally { MDC.clear(); }
        };
    };
}
```

Spring Boot applies this `TaskDecorator` to its executor by itself. With it, the line of the job came out with `"requestId":"req-12345678"`. A thread that you create by hand continues without it.

### The customer's name in somebody else's order

A handler did `MDC.put("customer", "ana")` and did not remove it. The next request, from another person, used the same thread:

```json
{"message":"order of another person","customer":"ana"}
```

Wrong information in the log is worse than none: you investigate the wrong person. Use `MDC.putCloseable` inside a `try`, as in the filter, and never a loose `put`.

### Exceptions: one line, with a limit

In text, one exception occupied about 50 lines, and tools that cut by line treat them as 50 events. In JSON it is one event, with `error.type`, `error.message` and `error.stack_trace` separated. Spring Boot lets you adjust it:

```properties
logging.structured.format.console=ecs
logging.structured.json.add.env=prod
logging.structured.json.rename.requestId=http.request.id
logging.structured.json.exclude=process.pid
logging.structured.json.stacktrace.root=first
logging.structured.json.stacktrace.max-length=8000
```

`root=first` shows the cause first, which is what you want to read. The size limit matters because collectors usually cut or discard very long lines.

### What it costs

| | Time per line | Size of 600,000 lines |
|---|---|---|
| text | 1.0 µs | 75 MB |
| `ecs` | 3.3 µs | 119 MB |

Measured writing to a file. For 100 lines per second, it is nothing. The size, however, is what the log tool charges for: remove the fields that nobody uses.

And the line that is **not** written should cost nothing: `log.debug("order {}", order)` with debug off took less than 1 ns. With `"order " + order`, it took 107 ns, because the text is built and thrown away.

## Trade-offs

- **JSON is bad for humans.** Keep the text in development. In the terminal, `jq` helps: `... | jq 'select(.durationMs > 1000)'`.
- **Field names are a contract.** `orderId` in one service and `order_id` in another ruin the search. Agree on a short list.
- **Do not put a password, token or document number** in a field. Structured, they become easy to search, also for whoever should not see them. An internal id is enough.
- **A log is not a metric.** Counting requests by searching logs is slow and expensive. For numbers, use Micrometer.
- **Logging everything costs more than it helps.** One line per relevant event, with good fields, is worth more than ten "entering the method".

## Documentation Links

- [Spring Boot: Logging](https://docs.spring.io/spring-boot/reference/features/logging.html) - doc
- [SLF4J manual: fluent API and key-value pairs](https://www.slf4j.org/manual.html) - doc
- [Logback: Mapped Diagnostic Context](https://logback.qos.ch/manual/mdc.html) - doc
- [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) - doc
- [W3C Trace Context](https://www.w3.org/TR/trace-context/) - doc
