---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Before your method runs, Spring takes several steps, and each error comes from a different step. Knowing which one gives 404, 405, 415 or 400 shortens the search a lot. This lesson follows a request step by step, and shows a header that disappears only on some routes.

## Use Cases

- Discover why the method was not called.
- Choose between a filter, an interceptor and `@ControllerAdvice`.
- Understand a 406 or a 415.

## Deep Dive

I ran everything with Spring Boot 4.2 and Spring Framework 7.1, writing down each step.

### The path of a request

```java
@RestController
@RequestMapping("/products")
class ProductController {

    @GetMapping("/{id}")
    Product one(@PathVariable Long id) { ... }

    @PostMapping
    ResponseEntity<Product> add(@Valid @RequestBody NewProduct body) {
        Product saved = service.save(body);
        return ResponseEntity.created(URI.create("/products/" + saved.id())).body(saved);
    }
}
```

```mermaid
sequenceDiagram
    participant C as Client
    participant D as DispatcherServlet
    participant I as Interceptor
    participant K as Controller
    C->>D: POST /products
    D->>D: which method? (404, 405)
    D->>I: preHandle
    D->>D: reads the body (400, 415)
    D->>K: calls the method
    K-->>D: object
    D->>D: writes the JSON (406)
    D->>I: postHandle, afterCompletion
    D-->>C: status and JSON
```

`DispatcherServlet` receives everything. It finds the method, fills in the parameters, calls it, and turns the answer into JSON.

### Each error has its step

| Request | Answer | Was the method executed? |
|---|---|---|
| Address that does not exist | 404 | no |
| `DELETE` where only `GET` exists | 405, with `Allow: GET` | no |
| Body as `text/plain` | 415 | no |
| `/products/abc`, with a `Long` id | 400 | no |
| Broken JSON, or refused by `@Valid` | 400 | no |
| Client only accepts XML | 406 | **yes** |

The last one is dangerous: the method runs, saves in the database, and only when writing the answer does Spring discover that it does not know how to make XML. The client sees an error, and the order was created.

To refuse before, declare what you produce:

```java
@PostMapping(produces = "application/json")
```

### Which route wins?

With `/products/{id}` and `/products/latest`, the request `/products/latest` went to the second. The most specific one wins, and not the first in the file. The slash at the end matters: `/products/5/` gave 404.

### The status is not automatic

A `@PostMapping` that returns an object answers **200**, and not 201. Use `ResponseEntity.created(...)`, as above, or `@ResponseStatus(HttpStatus.CREATED)`. And returning `null` gives 200 with an empty body, and not 404.

### A field too many is ignored

I sent `"admin": true` to a record without this field. It was accepted, with 200, and discarded. It is safe with a record made for the request. If you receive the **entity** directly, a field `admin` that exists there would be filled in by whoever sends it.

### Filter, interceptor or advice?

| | Sees | Use it for |
|---|---|---|
| Filter | everything, before Spring MVC | security, request identifier |
| `HandlerInterceptor` | which method will be called | measuring per route |
| `@RestControllerAdvice` | the exceptions | errors in one format |

### The header that disappears

I set a header in `postHandle`. It arrived in the answers of an object, and **did not arrive** in those of `ResponseEntity` and `String`. In these, the answer had already been sent. Set headers in a filter or in `preHandle`, before the method.

Another surprise: in an error, the interceptor ran twice, because Spring makes a second internal call, to `/error`. If you count requests in it, errors count double.

### See what was registered

```properties
logging.level.web=DEBUG
```

It shows which method answered each request. With Actuator, `/actuator/mappings` lists all the routes.

## Trade-offs

- **Do not create your own steps early.** Almost everything is solved with `@Valid`, an advice and a filter.
- **Virtual threads change who executes,** but the steps are the same. WebFlux is another path, with other classes.
- **Old names:** `MappingJackson2HttpMessageConverter` gave way to `JacksonJsonHttpMessageConverter`, with Jackson 3.

## Documentation Links

- [Java Web Internals: Unlock the secrets of Java web servers, frameworks, and application architecture (Packt, 2025) — Chapter 7, "Understanding internally how a request works in the Spring framework"](https://www.packtpub.com/en-us/product/java-web-internals-9781835889738) — doc
- [Spring Framework Reference — Annotated Controllers: @RequestMapping](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-requestmapping.html) — doc
- [Spring Framework Reference — Method Arguments (argument resolvers)](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-methods/arguments.html) — doc
- [Spring Framework Reference — HttpMessageConverter](https://docs.spring.io/spring-framework/reference/web/webmvc/message-converters.html) — doc
- [Spring Framework Reference — DispatcherServlet](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-servlet.html) — doc
