---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Understand how Spring Boot removes almost all explicit wiring from a Spring application: a single `@SpringBootApplication`-annotated class, plus a handful of *starter* dependencies on the classpath, is enough for Spring Boot to guess which beans the app needs and configure them automatically — a technique called *autoconfiguration*.

## Use Cases

- Bootstrapping a new web application without writing a `DispatcherServlet`, embedded server, or `ObjectMapper` configuration by hand: adding `spring-boot-starter-webmvc` is enough.
- Letting the presence of a driver JAR (e.g., a JDBC driver) on the classpath decide whether a `DataSource` bean gets created, instead of wiring it manually in every project.
- Overriding one autoconfigured piece (a custom `PasswordEncoder`, a custom `ObjectMapper`) while leaving everything else on the default path — autoconfiguration backs off when you supply your own bean.
- Reasoning about a dependency in terms of the *capability* it adds (web, security, data JPA) rather than memorizing which individual libraries and versions must be declared together.

## Deep Dive

### `@SpringBootApplication` is three annotations in one

The bootstrap class needs almost no code — its power comes from a single composite annotation:

```java
package tacos;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class TacoCloudApplication {

  public static void main(String[] args) {
    SpringApplication.run(TacoCloudApplication.class, args);
  }
}
```

`@SpringBootApplication` combines:

- `@SpringBootConfiguration` — a specialized `@Configuration`, marking the class as a source of bean definitions.
- `@EnableAutoConfiguration` — tells Spring Boot to automatically configure beans it thinks the app needs, based on the classpath and existing bean definitions.
- `@ComponentScan` — discovers `@Component`, `@Controller`, `@Service`, etc. in the package (and sub-packages) of the annotated class.

`SpringApplication.run()` is what actually bootstraps the application context, passing the configuration class and the command-line arguments.

### Starter dependencies bundle capabilities, not just libraries

A starter (`spring-boot-starter-webmvc`, `spring-boot-starter-data-jpa`, …) is a dependency descriptor with no library code of its own: it transitively pulls in everything needed for that capability, at versions the parent `spring-boot-starter-parent` POM has already validated together:

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-webmvc</artifactId>
</dependency>
```

Adding this one dependency brings in Spring MVC, an embedded servlet container, and Jackson — without pinning a single version number in the build file. The `<parent>` element (`spring-boot-starter-parent`) is what supplies that version management; the child POM only chooses *which* starters to include.

### Autoconfiguration only acts when nothing else already did the job

Autoconfiguration classes are `@Configuration` classes listed in a file inside the JAR: `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`. Spring Boot reads the list and applies conditions to each one. The most common are `@ConditionalOnClass` (a class must be on the classpath) and `@ConditionalOnMissingBean` (you have not defined a bean of that type):

```java
@AutoConfiguration
@ConditionalOnClass(DataSource.class)
class DataSourceAutoConfiguration {

  @Bean
  @ConditionalOnMissingBean
  DataSource dataSource(DataSourceProperties properties) {
    return properties.initializeDataSourceBuilder().build();
  }
}
```

This is why defining your own `@Bean` of a given type is enough to opt out of the corresponding autoconfiguration — Spring Boot backs off instead of producing a duplicate or conflicting bean.

### Component scanning finds what autoconfiguration doesn't provide

Autoconfiguration handles infrastructure beans (a `DataSource`, a `PasswordEncoder`); it does not know about application-specific classes. `@ComponentScan` (bundled inside `@SpringBootApplication`) is what discovers a hand-written controller:

```java
package tacos;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class HomeController {

  @GetMapping("/")
  public String home() {
    return "home";
  }
}
```

Because `HomeController` sits in the same package as the `@SpringBootApplication` class (or a sub-package), component scanning picks it up automatically — no explicit bean registration required.

### Book vs. today

The book (2019) uses Spring Boot 2 and Java 8. What changed since then:

- **Spring Boot 3:** needs Java 17, and the packages went from `javax.*` to `jakarta.*`.
- **Spring Boot 4:** `spring-boot-starter-web` became `spring-boot-starter-webmvc`. The old name still works, but is deprecated. The autoconfiguration was also split into one module per technology, so an `import` of an autoconfiguration class usually changes: `DataSourceAutoConfiguration` is now in `org.springframework.boot.jdbc.autoconfigure`.

The way it works, with starters and conditions, is the same.

## Trade-offs

- **It is harder to know why a bean exists.** Start the application with `--debug` and Spring Boot prints a report with each autoconfiguration, whether it was applied, and the condition that decided it.
- **`@ConditionalOnMissingBean` is the escape hatch** — defining your own bean of the same type is enough to override an autoconfigured one, so the framework is fully overridable, one bean at a time:

```java
@Bean
DataSource dataSource() {
  return new HikariDataSource(myCustomConfig); // autoconfigured DataSource backs off
}
```

- **JAR-first packaging is a deliberate cloud-era choice** — Spring Initializr defaults new projects to executable JAR packaging (embedded server) instead of WAR, which suits container/cloud deployment but is a mental shift for anyone used to deploying WARs to a standalone app server.

## Lab

In this lab you get a tiny Spring Boot autoconfiguration with the skeleton ready and two empty spots. Your job is to implement the default service and make the autoconfiguration **back off** when the application already has its own bean. The core idea is to feel the mechanism Spring Boot uses for `DataSource` and `ObjectMapper`: the autoconfiguration offers a default, but never fights what the user defined.

**The scenario**

An autoconfiguration contributes a default `GreetingService`, and the test checks both situations: nobody defined the bean, and the user defined theirs.

- `GreetingService`: the interface, with a single `greet()` method.
- `DefaultGreetingService`: the default implementation, still without a body.
- `GreetingAutoConfiguration`: the `@AutoConfiguration` class with the `@Bean greetingService()` method that returns the default.
- `GreetingAutoConfigurationTest`: uses `ApplicationContextRunner` to start just this autoconfiguration, without booting a whole application. One test defines nothing, the other registers a `CustomGreetingConfig` with its own `GreetingService`.

**What you will do, step by step**

1. **Implement the default service (TODO-00).** In `DefaultGreetingService.greet()`, replace the `UnsupportedOperationException` with a return of `"Hello from the default greeting service!"`, exactly that text, because the test compares the string.
2. **Make the default back off (TODO-01).** In `GreetingAutoConfiguration`, add `@ConditionalOnMissingBean` to the `greetingService()` method. Without it, the second test's context would have two beans of the same type (the user's and the default) and `hasSingleBean` would fail. With the annotation, the default only exists when nobody else defined a `GreetingService`.

**How you know you are done**

`mvn test` is green. You should be able to explain why an autoconfiguration must be conditional: it is loaded for every application, so it can only act when the user has not decided anything, and the second test proves the user's bean wins.

**Prerequisites:** basic dependency injection (`@Bean`, `@Configuration`) and the Spring Boot autoconfiguration concept (`@ConditionalOnClass`, `@ConditionalOnMissingBean`).

**How to run it:** clone the repository, go into `spring-concepts/spring-boot-autoconfiguration` and run `mvn test`. The tests start out failing because of the `UnsupportedOperationException` and the two `TODO` comments; keep running until they all pass.

## Documentation Links

- [Spring in Action, 5th Edition (Manning, 2019) — Chapter 1: "Getting started with Spring", p. 3-18](https://www.manning.com/books/spring-in-action-fifth-edition) — doc
- [Spring Boot Reference — Using Spring Boot](https://docs.spring.io/spring-boot/reference/using/index.html) — doc
- [Spring Boot Reference — Auto-configuration](https://docs.spring.io/spring-boot/reference/using/auto-configuration.html) — doc
- [Spring Initializr](https://start.spring.io) — doc
