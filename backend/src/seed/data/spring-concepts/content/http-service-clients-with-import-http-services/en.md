---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Calling another service usually becomes a class full of URLs, headers and conversions. With an **HTTP service client**, you write only an interface, and Spring creates the implementation. Spring Framework 7 and Boot 4 removed the last manual step: `@ImportHttpServices` registers the interfaces, and the address and the timeouts go in the properties.

The convenience has a known risk. In "A Note on Distributed Computing" (1994), Waldo and colleagues argued that a remote call should not be disguised as a local one, because latency and partial failure do not disappear. The interface looks like an ordinary object, and it is not. This concept shows how to use it without forgetting that.

The outputs come from an application on Spring Boot 4.2.1 and Java 25.

## Use Cases

- **Consuming another team's API** with a typed contract.
- **Many calls to the same service**, with the same address, headers and timeouts.
- **Replacing `RestTemplate`**, deprecated and marked for removal.
- **Replacing OpenFeign** without an extra dependency.

## Deep Dive

### The interface

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-restclient</artifactId>
</dependency>
```

```java
public interface StockClient {

    @GetExchange("/stock/{id}")
    Stock find(@PathVariable int id);

    @PostExchange("/stock/{id}/reservations")
    Reservation reserve(@PathVariable int id, @RequestBody ReservationRequest body);
}
```

```java
@SpringBootApplication
@ImportHttpServices(group = "stock", types = StockClient.class)
public class ShopApplication { }
```

```properties
spring.http.serviceclient.stock.base-url=https://stock.internal
```

`StockClient` is now a bean, injected via the constructor like any other. The **group** is the name that links the interfaces to the configuration. For many interfaces, use `basePackages` instead of `types`.

If the address is missing, the application **starts normally** and fails at the first call:

```
IllegalArgumentException: URI with undefined scheme
```

### The timeout you have to ask for

An endpoint of the other service took 6 seconds:

| Configuration | Result |
|---|---|
| default | waited all 6,008 ms |
| `read-timeout=1s` | `ResourceAccessException` after 1,018 ms |

By default, there is no read limit. If the other service hangs, your threads hang with it. Set both, always:

```properties
spring.http.serviceclient.stock.connect-timeout=500ms
spring.http.serviceclient.stock.read-timeout=1s
```

`spring.http.clients.read-timeout` sets a value for all clients, and the group can override it.

### Errors

A 404 became an exception:

```
HttpClientErrorException.NotFound: 404 Not Found: "{"status":404,"error":"Not Found",...}"
```

There are three different families, and each asks for a different response:

| Exception | What happened | Trying again helps? |
|---|---|---|
| `HttpClientErrorException` (4xx) | your request is wrong | no |
| `HttpServerErrorException` (5xx) | the other side failed | maybe |
| `ResourceAccessException` | no answer came: timeout, connection | maybe, and **the other side may have done the work** |

The last line is the partial failure from the paper. After a timeout in `reserve`, you do not know whether the reservation exists. Only repeat it if the operation is idempotent (see `idempotency` and `resilience-retryable-concurrency-limit-and-circuit-breakers`).

Translate at the boundary, so that the rest of the code does not know about HTTP:

```java
@Service
class StockGateway {

    private final StockClient client;

    StockGateway(StockClient client) { this.client = client; }

    Optional<Stock> find(int id) {
        try {
            return Optional.of(client.find(id));
        } catch (HttpClientErrorException.NotFound e) {
            return Optional.empty();
        }
    }
}
```

### Headers and authentication for a group

What does not fit in the properties goes in a bean:

```java
@Bean
RestClientHttpServiceGroupConfigurer stockAuth(TokenProvider tokens) {
    return groups -> groups.filterByName("stock").forEachClient((group, builder) ->
            builder.requestInterceptor((request, body, execution) -> {
                request.getHeaders().setBearerAuth(tokens.current());
                return execution.execute(request, body);
            }));
}
```

Use an interceptor, and not `defaultHeader`, for a token that expires: `defaultHeader` is evaluated only once, when the client is created.

`RestClientCustomizer` beans also apply to these clients. In the test, a header added in one arrived in the call made by the interface.

## Trade-offs

- **Interface or direct `RestClient`.** For one or two calls, `RestClient` is less indirection. The interface pays off when there are several to the same service, or when it documents the contract.
- **The interface hides the cost.** `client.find(id)` inside a loop is one network call per item. Name the class so that it is obvious (`StockClient`, and not `StockRepository`), and look for an endpoint that takes several ids.
- **Handwritten or generated.** If the other service publishes an OpenAPI document, generating the client avoids typing errors and shows the differences when it changes. See `openapi-generator-contract-first-code-generation-with-maven`.
- **Testing the interface with a mock does not test the HTTP.** A wrong path or field name passes. Have at least one test against a real HTTP server, such as WireMock or `MockWebServer`.

## Documentation Links

- [A Note on Distributed Computing (Waldo, Wyant, Wollrath and Kendall, 1994)](https://doi.org/10.1007/3-540-62852-5_6) - paper
- [Spring Framework Reference: REST Clients](https://docs.spring.io/spring-framework/reference/integration/rest-clients.html) - doc
- [Spring Boot Reference: Calling REST Services](https://docs.spring.io/spring-boot/reference/io/rest-client.html) - doc
