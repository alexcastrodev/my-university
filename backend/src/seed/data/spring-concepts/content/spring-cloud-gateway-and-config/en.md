---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

With ten services, two problems appear in all of them: who receives the requests from outside, and where the configuration is. **Spring Cloud Gateway** is a single entrance that routes to the services. **Spring Cloud Config** serves the configuration from a Git repository.

Both work with a few lines, and the defaults leave gaps that only appear in production. This concept finds them: a forged header that goes through, a call without a time limit, an error that says 500 instead of 504 and a configuration that changes in only half of the application.

The outputs come from Spring Boot 4.2.1 with Spring Cloud 2026.0.1.

## Use Cases

- **One address for many services**, with TLS, authentication and limits in one place.
- **Migrating a monolith in parts**, by moving one route at a time.
- **Changing a value in many instances** without a new build, with the history in Git.

## Deep Dive

### A route

```yaml
# spring-cloud-starter-gateway-server-webmvc
spring:
  cloud:
    gateway:
      server:
        webmvc:
          routes:
            - id: orders
              uri: http://orders:8081
              predicates:
                - Path=/api/orders/**
              filters:
                - StripPrefix=2
```

`/api/orders/42` arrives at the service as `/42`. There are two versions of the gateway: this one, over Spring MVC, and one over WebFlux. With virtual threads, the MVC one serves most cases, and the code is ordinary code.

### Gap 1: the header the client invents

It is common for the gateway to authenticate and tell the services who the user is, in a header such as `X-User-Id`. The request was made from outside, with that header already filled in:

```bash
curl -H 'X-User-Id: admin' https://shop.example/api/orders/echo
```

```
no filter:                                {"x-user-id": "admin", ...}
with RemoveRequestHeader=X-User-Id:       (the header does not arrive)
```

By default, the gateway **passes on** what it receives. Remove every header in which the services trust, before writing yours:

```yaml
filters:
  - RemoveRequestHeader=X-User-Id
```

It is better still if the service does not trust a header: let it validate the token (`Authorization` is also passed on).

`X-Forwarded-For` is the opposite: the gateway only sends it if you say which proxies are in front of it, in `trusted-proxies`. Without that, the service does not know the address of the client.

### Gap 2: no time limit

The service was changed to take 5 seconds:

| Configuration | Response from the gateway |
|---|---|
| default | `200` in **5.0 s** |
| `spring.http.clients.read-timeout: 2s` | `500` in 2.1 s |

Without a limit, one slow service holds the requests of all the others in the gateway. Always configure:

```yaml
spring:
  http:
    clients:
      connect-timeout: 1s
      read-timeout: 2s
```

### Gap 3: the wrong error

The limit works, and the status is wrong. `500` says that the gateway broke, and the alert goes to the wrong team. The same happens when the service is down. One class corrects it:

```java
@RestControllerAdvice
class GatewayErrors {
    @ExceptionHandler
    ProblemDetail io(ResourceAccessException e) {
        var timeout = e.getCause() instanceof HttpTimeoutException
                   || e.getCause() instanceof SocketTimeoutException;
        return ProblemDetail.forStatus(timeout ? HttpStatus.GATEWAY_TIMEOUT : HttpStatus.BAD_GATEWAY);
    }
}
```

| Situation | Before | After |
|---|---|---|
| slow service | `500` | `504` |
| service down | `500` | `502` |

### Configuration in a Git repository

The server is an application with `spring-cloud-config-server` and `@EnableConfigServer`. It reads `orders.yml` from the repository and serves it at `/orders/default`. The client asks at startup:

```yaml
spring:
  application:
    name: orders
  config:
    import: "configserver:http://config:8888"
```

If the server is down, the application **does not start**: `ConfigClientFailFastException`. That is usually good, since starting with wrong values is worse. With `optional:configserver:...`, it starts without them.

### Half of the application changes

`fee.percent` went from 5 to 9 in Git. After the commit, nothing changes. After a `POST /actuator/refresh`:

| How the value is read | Before | After |
|---|---|---|
| `@Value` in an ordinary bean | 5 | **5** |
| `@ConfigurationProperties` | 5 | 9 |
| `@Value` in a `@RefreshScope` bean | 5 | 9 |

The endpoint replied `["config.client.version","fee.percent"]`, as if everything had changed. In the same application, part of the code charges 5% and the other part 9%. Use `@ConfigurationProperties` for whatever can change.

And the refresh is **per instance**. With four replicas, you need to call the four (or use Spring Cloud Bus). In between, they respond differently.

### The gateway is not the place for rules

Everything goes through it, so it is tempting to put there a calculation, a composition of responses, a rule about a customer. In a few months it is a monolith that every team needs to change. Saltzer, Reed and Clark gave the argument in 1984: what only the ends know how to do correctly must be done at the ends. Authorization over an order belongs to the order service.

## Trade-offs

- **It is a single point of failure.** More than one replica, simple configuration, and its own alerts.
- **One more hop in each request.** A few milliseconds, and one more place to look when something goes wrong. Propagate the trace.
- **Perhaps the platform already does it.** On Kubernetes, the Gateway API and an Ingress route, terminate TLS and limit. Spring Cloud Gateway is worth it when the routing needs Java code.
- **The same applies to the configuration.** `ConfigMap` and environment variables, changed by a deploy, give the same version to all the replicas and an easy way back. Prefer them, unless changing without a deploy is a real requirement.
- **Passwords do not go in this Git.** Use a secret manager, such as Vault. And require authentication in the Config Server: by default, whoever reaches the port reads everything.

## Documentation Links

- [End-to-End Arguments in System Design (Saltzer, Reed and Clark, ACM TOCS 1984)](https://doi.org/10.1145/357401.357402) - paper
- [Spring Cloud Gateway Reference](https://docs.spring.io/spring-cloud-gateway/reference/) - doc
- [Spring Cloud Config Reference](https://docs.spring.io/spring-cloud-config/reference/) - doc
