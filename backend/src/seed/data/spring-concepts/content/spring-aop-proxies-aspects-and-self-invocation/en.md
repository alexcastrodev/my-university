---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Timing, security checks, transactions and caching are needed in many methods, and none of them is what those methods are about. Kiczales and his colleagues at Xerox PARC named the problem in 1997: some design decisions **cross-cut** the basic functionality, and writing them inline produces *tangled* code. Their example was a component of an optical character recognition system. The clean version had 768 lines, and the version with the optimizations mixed in had 35,213.

Aspect-oriented programming moves such a decision to one place, the **aspect**, and states where it applies. Spring implements this with **proxies**: the bean you inject is not your object, it is a wrapper that runs the advice and then calls your object. `@Transactional`, `@Async`, `@Cacheable`, `@Retryable` and Spring Security's `@PreAuthorize` all work this way by default, so they all share the same blind spot. A call that does not go through the wrapper gets no advice, with no error and no warning.

This concept shows how the proxy is built, which calls it intercepts and which it misses. All outputs were produced with Spring Boot 4.2.1 on JDK 25.

## Use Cases

- **Explaining why an annotation "does nothing".** Most reports of `@Transactional` or `@Cacheable` being ignored are a call that never reached the proxy.
- **Measuring or auditing many methods** without editing each one.
- **Applying a company rule**, such as "every method marked `@Audited` leaves a record", in one tested class.
- **Reading a stack trace** that has `$$SpringCGLIB$$` and `ReflectiveMethodInvocation` between two of your methods.

## Deep Dive

### An aspect, and the vocabulary

```java
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
@interface Timed {}

@Aspect
@Component
class TimingAspect {

    @Around("@annotation(com.example.Timed)")
    Object time(ProceedingJoinPoint call) throws Throwable {
        long start = System.nanoTime();
        try {
            return call.proceed();
        } finally {
            log.info("{} took {} us", call.getSignature().toShortString(),
                (System.nanoTime() - start) / 1_000);
        }
    }
}
```

- The **advice** is the code that runs: the `time` method.
- The **pointcut** says where: any method annotated with `@Timed`.
- The **join point** is one concrete interception. In Spring AOP it is always a method execution on a Spring bean.

In Spring Boot 4 the dependency is `spring-boot-starter-aspectj`. Besides `@Around` there are `@Before`, `@AfterReturning`, `@AfterThrowing` and `@After`. Prefer the weakest one that does the job, because an `@Around` advice controls the call completely. This one forgets to call `proceed()`:

```java
@Around("@annotation(com.example.Forgetful)")
Object broken(ProceedingJoinPoint call) { return null; }
```

The caller receives `null`, and the body of the real method never runs.

### What you inject is a wrapper

```java
System.out.println(reports.getClass().getSimpleName());
System.out.println(AopUtils.getTargetClass(reports).getSimpleName());
```

```
Reports$$SpringCGLIB$$1
Reports
```

Spring found an advice that matches a method of `Reports` and put a proxy in the container in place of the object. A bean with no matching advice is left alone: `plain.getClass()` prints just `Plain`.

There are two kinds of proxy:

| | CGLIB | JDK dynamic proxy |
|---|---|---|
| How | generates a subclass of your class | generates a class that implements your interfaces |
| Class name seen | `GreeterImpl$$SpringCGLIB$$0` | `$Proxy43` |
| Injecting by concrete class | works | fails, it is not a `GreeterImpl` |
| Used when | default in Spring Boot | `spring.aop.proxy-target-class=false` and the bean has an interface |

### Which calls are intercepted

Two aspects, `outer` (`@Order(1)`) and `inner` (`@Order(2)`), were applied to `@Timed` methods, and each kind of call was tried:

| Call | Result |
|---|---|
| from another bean | `outer> inner> build <inner <outer` |
| `this.build()` inside the same class | `build` |
| from the bean's own `@PostConstruct` | `build` |
| `private` method | `priv` |
| `static` method | `st` |
| `final` method | runs, on the wrong object (see below) |
| package-private method, same package | `outer> inner> pkg <inner <outer` |

The rule behind the table: the proxy is a subclass that holds a reference to your real object. A call through the proxy runs the advice and is then forwarded to the real object. From there on, `this` is the real object, and it knows nothing about the proxy.

The order of the aspects is that of nested layers: the lowest `@Order` value enters first and leaves last.

### The final method trap

CGLIB cannot override a `final` method, so the call runs directly **on the proxy instance**. Spring creates that instance without running your constructor, so its fields are empty:

```java
@Timed
public final void fin() { log.add("fin self=" + self); }
```

```
fin self=null
```

`self` is an injected field, filled in the real object. The result is a `NullPointerException` in a class whose injection is correct. In Kotlin, classes and methods are `final` by default, which is why the `kotlin-spring` compiler plugin exists.

### Fixing self-invocation

In order of preference:

**1. Move the method to another bean.** The call then crosses a proxy. It often reveals that the class had two responsibilities.

```java
@Service
class Split {
    private final Reports reports;
    Split(Reports reports) { this.reports = reports; }
    void go() { reports.build(); }          // intercepted
}
```

**2. Use the programmatic API**, when there is one. For transactions it is `TransactionTemplate`, and there is no proxy to miss.

**3. Inject the bean into itself.** It works, and it needs `@Lazy` to break the cycle. Leave a comment, because the next reader will want to "simplify" it.

```java
@Autowired @Lazy Reports self;
public void viaSelf() { self.build(); }     // intercepted
```

**4. Weave with AspectJ**, at compile time or load time. The advice goes into the bytecode, so `this.build()` is intercepted too. It costs a build plugin or a Java agent.

## Trade-offs

- **One place to change, one more place to look.** The method no longer shows everything that happens when it is called. An explicit annotation such as `@Timed` leaves a clue in the code. A pointcut such as `execution(* com.example..*Service.*(..))` leaves none, and it stops matching when someone renames a package.
- **The failure is silent.** A missed call compiles, runs and returns the right value. Cover it with a test that checks the effect (the row was rolled back, the cache was used), and not that the annotation is present.
- **Aspects compose, and the order matters.** A retry has to be outside the transaction to get a new one on each attempt. Without `@Order`, the order between two aspects is undefined.
- **Not for business rules.** Aspects suit technical concerns that apply equally to many methods. If the advice needs to know about one specific method, a normal call is clearer:
  ```java
  audit.record(order);   // visible, searchable, testable
  ```
- **Proxies cover Spring beans only.** An object created with `new`, such as a JPA entity, is never advised by Spring AOP.

## Documentation Links

- [Aspect-Oriented Programming (Kiczales et al., ECOOP 1997)](https://doi.org/10.1007/BFb0053381) - paper
- [Spring Framework Reference: Proxying Mechanisms](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html) - doc
- [Spring Framework Reference: Aspect Oriented Programming with Spring](https://docs.spring.io/spring-framework/reference/core/aop.html) - doc
- [Spring Framework Reference: Declaring Advice](https://docs.spring.io/spring-framework/reference/core/aop/ataspectj/advice.html) - doc
