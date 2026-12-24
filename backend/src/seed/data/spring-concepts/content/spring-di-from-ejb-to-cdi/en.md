---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`@Autowired` and `@Inject` do the same thing — that's not a coincidence, it's the end of a lineage. Dependency injection in enterprise Java didn't start as a Spring feature: it grew out of EJB's container-managed components in the late 1990s, matured into a formal, framework-independent specification (Jakarta CDI — Contexts and Dependency Injection), and today Spring, Quarkus, and every serious Jakarta EE server implement (or interoperate with) the same underlying concepts: beans, bean types, qualifiers, and scopes. Understanding CDI as the shared vocabulary — not a Spring-specific idea — explains why `@Inject`/`@Autowired`, `@Named`/`@Component`, and `@Qualifier` exist side by side and mean almost the same thing.

## Use Cases

- Reading unfamiliar Jakarta EE / Quarkus code that uses `@Inject`/`@ApplicationScoped`/`@Singleton` and recognizing it as the same mental model as Spring's `@Autowired`/`@Component`/singleton beans, just spelled differently.
- Disambiguating multiple implementations of the same interface with a qualifier (`@Qualifier`/custom annotation in CDI, `@Qualifier`/`@Primary` in Spring) instead of falling back to string-based bean names.
- Understanding when each framework finds a missing dependency: during the build or at startup.
- Writing portable DI code (`jakarta.inject.@Inject`/`@Named`/`@Singleton`) when a codebase might need to run on more than one container, instead of committing to framework-proprietary annotations everywhere.

## Deep Dive

### Where DI came from: EJB and the deployment descriptor

Before annotations, Java EE dependency management was declared entirely in XML. An EJB's type, transaction behavior, and security role lived in `ejb-jar.xml`, separate from the Java source:

```xml
<ejb-jar>
  <enterprise-beans>
    <session>
      <ejb-name>OrderService</ejb-name>
      <ejb-class>com.company.ejb.OrderServiceBean</ejb-class>
      <session-type>Stateless</session-type>
      <transaction-type>Container</transaction-type>
    </session>
  </enterprise-beans>
</ejb-jar>
```

The EJB container handled instantiation, lifecycle, transactions, and security for the developer — an early, working implementation of Inversion of Control — but every small change meant editing XML, recompiling, and redeploying. Java EE 5 (2006) replaced this with annotations directly on the class:

```java
@Stateless
public class OrderServiceBean {
    @PersistenceContext
    private EntityManager em;

    public void processOrder(Order order) {
        em.persist(order);
    }
}
```

Same behavior, no external file — the container reads `@Stateless` and `@PersistenceContext` directly off the class at deploy time.

### CDI: dependency injection as a specification, not a framework feature

Jakarta CDI formalizes what "the container resolves your dependencies" means, independent of who implements it. Its core vocabulary:

- **Bean** — any class the container manages (instantiates, tracks the lifecycle of, injects where needed).
- **Bean Type** — every type a bean can be injected as (its interfaces, superclasses, and itself).
- **Qualifier** — an annotation that disambiguates between multiple beans of the same type.
- **Scope** — how long a bean instance lives (`@ApplicationScoped`, `@RequestScoped`, `@Dependent`, ...).

```java
public interface PaymentProcessor {
    void process(Payment payment);
}

@ApplicationScoped
public class PaypalProcessor implements PaymentProcessor { /* ... */ }

@Inject
PaymentProcessor processor;  // container resolves this to a PaypalProcessor instance
```

The consuming code never names the concrete class — it declares the abstraction it needs, and the container supplies an instance. When more than one implementation exists, a `@Qualifier`-annotated annotation disambiguates:

```java
@Qualifier
@Retention(RetentionPolicy.RUNTIME)
@Target({ElementType.FIELD, ElementType.TYPE, ElementType.METHOD})
public @interface Paypal {}

@Paypal @ApplicationScoped
public class PaypalProcessor implements PaymentProcessor { /* ... */ }

@Inject @Paypal
PaymentProcessor processor;   // now unambiguous
```

### Spring and Quarkus: two different relationships to the same spec

Spring predates CDI's standardization — it built its own IoC container and its own annotations (`@Autowired`, `@Component`, `@Service`, `@Repository`) before CDI existed. Rather than staying isolated, Spring later added support for the equivalent JSR-330 (`jakarta.inject`) annotations, so both styles work today and are functionally equivalent inside an `ApplicationContext`:

```java
// Spring's own annotation
@Autowired
private PaymentProcessor processor;

// The CDI/JSR-330 equivalent — resolves the same way
@Inject
private PaymentProcessor processor;
```

Quarkus took the opposite path: it was built from the start inside the Jakarta EE era and implements CDI directly via its own container implementation, Arc, optimized for fast startup and low memory rather than for the classic application-server profile. Quarkus code using `@Inject`/`@ApplicationScoped`/`@Singleton` is, by design, portable to any compliant CDI container (Payara, WildFly, TomEE) with little or no change — Spring's compatibility is closer, more pragmatic add-on support than native implementation.

### When each one discovers a mistake

I tested Quarkus 4.0 and Spring Boot 4.2 with the same mistakes:

| Mistake | Quarkus | Spring |
|---|---|---|
| no bean of the requested type | the **build** fails: `UnsatisfiedResolutionException` | the application does not start |
| two beans of the same type | the **build** fails: `AmbiguousResolutionException` | the application does not start |
| two beans, and the field has the name of one of them | the build fails | uses the bean with that name |

Quarkus resolves the dependencies during the build. For this reason, the mistake appears even before the application runs. Spring resolves them at startup. A test with `@SpringBootTest` finds the mistake before production.

The last row deserves care. In Spring, renaming a field can change the bean that you receive. Use a qualifier when there is more than one.

### When each bean is created

| Annotation | When it is created |
|---|---|
| singleton in Spring | at startup |
| `@ApplicationScoped` in Quarkus | on the first call to a method |
| `@Singleton` in Quarkus | when it is injected |
| `@Dependent` in Quarkus | one for each place that injects it |

With `@ApplicationScoped`, Quarkus injects a proxy, a stand-in object. The constructor ran twice in my test: once for the proxy, and once for the real bean. **Do not do important work in the constructor;** use `@PostConstruct`.

## Trade-offs

- **`@Inject` has no `required = false`.** For an optional dependency, use `Optional<T>`, `@Nullable` or `Provider<T>`. I tested the three in Spring, and the application started without the bean.
- **`@Named` is a singleton in Spring.** The JSR-330 specification describes a new instance for each injection, but Spring uses its own rule. In Quarkus, a class with only `@Named` is not even a bean, and the build failed. If you move code from one to the other, write the scope.
- **`@Component` allows creating your own annotations,** such as `@UseCase`. `@Named` does not.
- **Choose one style for the project.** In a Spring application, use the Spring annotations, which have more options. In Quarkus and Jakarta EE, use the CDI ones.
- **Versions.** The book uses CDI 4.0. Jakarta EE 11 has CDI 4.1, and Jakarta EE 12 is still in development (December 2026). The ideas of this lesson did not change.

## Documentation Links

- [Jakarta Contexts and Dependency Injection (CDI) — specification page](https://jakarta.ee/specifications/cdi/) — doc
- [Spring Framework Reference — Using JSR 330 Standard Annotations](https://docs.spring.io/spring-framework/reference/core/beans/standard-annotations.html) — doc
- [Spring Framework Reference — Autowiring Collaborators (@Autowired)](https://docs.spring.io/spring-framework/reference/core/beans/annotation-config/autowired.html) — doc
- [Quarkus — Introduction to Contexts and Dependency Injection (Arc)](https://quarkus.io/guides/cdi) — doc
