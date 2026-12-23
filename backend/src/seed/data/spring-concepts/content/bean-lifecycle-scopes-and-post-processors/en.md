---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A Spring bean is an ordinary object whose life is run by someone else. The container creates it, injects its dependencies, calls its initialization methods, may replace it with a proxy, and later destroys it. Knowing that order answers questions that otherwise look like bad luck: why a field is `null` in the constructor, why `@Transactional` does nothing inside `@PostConstruct`, why one user sees another user's data.

This concept shows the order as it was printed by a Spring Boot 4.2.1 application, and then the scopes, which decide how many instances exist and for how long.

## Use Cases

- **Opening and closing a resource** together with the application: a connection, a file, a consumer.
- **Running something once at startup**, at the right moment.
- **Holding data of the current request** without passing it through every method.
- **Understanding a framework**: `@Autowired`, `@Transactional` and `@ConfigurationProperties` are all implemented by post-processors.

## Deep Dive

### The order, printed

One bean implements every hook, and each writes a line:

```
0  BeanFactoryPostProcessor (no bean exists yet)
1  constructor
2  setter injection
3  BeanPostProcessor before
4  @PostConstruct
5  afterPropertiesSet
6  initMethod
7  BeanPostProcessor after (proxies are created here)
8  afterSingletonsInstantiated
9  SmartLifecycle.start
10 ApplicationRunner
11 ApplicationReadyEvent
   ... the application runs ...
12 SmartLifecycle.stop
13 @PreDestroy
14 DisposableBean.destroy
```

Steps 1 to 7 happen for each bean, one after the other. From 8 on, all singletons exist.

### What the order explains

- **Between 1 and 2**, fields and setters are still empty. Use constructor injection, and a dependency can also be `final` and never be missing.
- **Between 4 and 7**, the proxy does not exist yet. A call to a `@Transactional` method inside `@PostConstruct` has no transaction, because the proxy that would open it is only created at step 7.
- **In 4, other beans may not be ready.** Only your own dependencies are. Work that needs the whole application goes in an `ApplicationRunner` or in a listener for `ApplicationReadyEvent`.

You will rarely need more than two of these:

```java
@Component
class PriceFeed {
    @PostConstruct void open()  { /* validate, open */ }
    @PreDestroy    void close() { /* close */ }
}
```

`@PreDestroy` runs on a normal shutdown (`SIGTERM`). With `kill -9`, or when the container runs out of memory, nothing runs. Do not leave there something that data correctness depends on.

### Post-processors: how the framework works

A `BeanPostProcessor` receives each bean and returns it, or something in its place. That is how the proxy of `@Transactional` appears (see `spring-aop-proxies-aspects-and-self-invocation`). `@Autowired` and `@PostConstruct` are also processed by one.

A `BeanFactoryPostProcessor` acts earlier, on the **definitions**, before any object exists. That is where `${...}` gets resolved. If you declare one in a `@Bean` method, make the method `static`, so that Spring does not need to create the configuration class too early.

You will almost never write one. An example of a legitimate case is a library that needs to act on every bean with a certain annotation.

### Singleton: one instance, many threads

The default scope is `singleton`: one instance per container. In a web application, that instance serves all requests at the same time. This controller has a bug:

```java
@RestController
class Web {
    private String user;                     // shared by everyone

    @GetMapping("/field")
    String field(@RequestParam String user) throws Exception {
        this.user = user;
        Thread.sleep(5);                     // any work
        return this.user;
    }
}
```

200 requests, 20 at a time, each one with its own name. The answer came with the name of another user in **197** of them. With one request at a time, in a manual test, it always works.

The rule is simple: a singleton has no field that changes per request. Dependencies and configuration only.

### Prototype, and the surprise when injecting it

`prototype` creates an instance on each request to the container. The surprise is that injection is **one** request:

```java
@Component
class Holder {
    private final Report direct;                     // always the same one
    private final ObjectProvider<Report> provider;   // a new one on each getObject()
}
```

| Access | Two calls return |
|---|---|
| the injected field | the same instance |
| `provider.getObject()` | different instances |

And the container does not keep track of a prototype after delivering it: the `@PreDestroy` of the example **was never called**. If the object needs closing, it is up to whoever asked for it. In most cases, `new Report()` is clearer.

### Request scope

```java
@Component
@RequestScope
class CurrentUser { ... }
```

The same 200 requests, now with this bean, gave **0** wrong answers. The controller, a singleton, receives a proxy (`CurrentUser$$SpringCGLIB$$0`), and each call goes to the instance of the current request.

Outside a request there is no instance to go to:

```
ScopeNotActiveException: Scope 'request' is not active for the current thread
```

That includes an `@Async` method, a scheduled task and a message consumer. There, pass the data as a parameter.

### Circular dependencies

`A` needs `B` in the constructor, and `B` needs `A`. Spring Boot refuses to start:

```
The dependencies of some of the beans in the application context form a cycle:
┌─────┐
|  a
↑     ↓
|  b
└─────┘
```

The message mentions `spring.main.allow-circular-references`. It hides the problem. A cycle nearly always means that a third responsibility is hidden in the two. Extract it into `C`, or publish an event (see `spring-application-events`).

## Trade-offs

- **Constructor or `@PostConstruct`.** For validating and assigning, the constructor is enough, and works in a test without Spring. Leave `@PostConstruct` for what needs the bean complete.
- **Slow work at startup delays readiness.** Loading a cache for 40 seconds in `@PostConstruct` keeps the port closed, and the orchestrator may kill the application. In an `ApplicationRunner` the port is already open, but readiness is only reported afterwards.
- **`@Lazy` and `lazy-initialization` start faster** and move the failure from deploy time to the first request. Good in development, risky in production:
  ```properties
  spring.main.lazy-initialization=true
  ```
- **Request scope is convenient and hides a dependency.** The method signature no longer shows what it needs. A parameter is more explicit, and is easier to test.
- **A `BeanPostProcessor` runs for every bean.** A slow one, or one with an error, affects the entire startup.

## Documentation Links

- [Spring Framework Reference: Customizing the Nature of a Bean](https://docs.spring.io/spring-framework/reference/core/beans/factory-nature.html) - doc
- [Spring Framework Reference: Bean Scopes](https://docs.spring.io/spring-framework/reference/core/beans/factory-scopes.html) - doc
- [Spring Framework Reference: Container Extension Points](https://docs.spring.io/spring-framework/reference/core/beans/factory-extension.html) - doc
- [Inversion of Control Containers and the Dependency Injection pattern (Martin Fowler)](https://martinfowler.com/articles/injection.html) - doc
