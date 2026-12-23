---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Spring Boot 4 brings Spring Framework 7, Jackson 3, and a framework divided into small modules. Upgrading breaks the build in several places, and that is the easy part: the compiler tells you where. The dangerous part is what keeps compiling and starts behaving differently.

Putting it off is common. In a 2017 study of more than 4,600 projects, Kula and colleagues found that 81.5% kept outdated dependencies, and that the developers saw updating as extra work. It costs more later: security fixes only come out for supported versions, and two jumps together are harder than one at a time.

For this concept, a small application was written on Spring Boot 3.5.7 and taken to 4.2.1. Everything below happened to it.

## Use Cases

- **Planning the migration** of an application on 3.x.
- **Reviewing a pull request** that changes only the version number.
- **Understanding an example from the internet** written for 3.x that does not compile.

## Deep Dive

### Before: get ready on 3.5

1. Go to the latest 3.5.x and remove every use of deprecated API. What was deprecated in 3.x is what disappeared in 4.
2. Have a test that compares the **JSON** of the main endpoints with a saved file. It is what will catch the changes that give no error.
3. Check that your libraries have a version for Spring Boot 4. The minimum is Java 17, and Jakarta EE 11 is the base. Undertow is no longer supported.

### What breaks loudly

| Error | Fix |
|---|---|
| `spring-boot-starter-aop` has no version | now it is `spring-boot-starter-aspectj` |
| `com.fasterxml.jackson.databind` does not exist | `tools.jackson.databind` |
| `org.springframework.boot.web.client.RestTemplateBuilder` | `org.springframework.boot.restclient`, in `spring-boot-starter-restclient` |
| `@MockBean` does not exist | `@MockitoBean`, from Spring Framework |
| `@AutoConfigureMockMvc` in another package | `org.springframework.boot.webmvc.test.autoconfigure`, in `spring-boot-starter-webmvc-test` |

These took minutes. `RestTemplate` still compiles, with a warning that it will be removed. Use `RestClient` in new code.

### What breaks silently: Flyway

The application had `flyway-core`, and that was enough on 3.5. On 4.2:

```
3.5.7   tables created by Flyway: 1
4.2.1   tables created by Flyway: 0
```

It compiled, started, and answered. The migrations simply did not run. In Spring Boot 4, the autoconfiguration of each technology is in its own module, and the library alone no longer brings it. The fix is the starter:

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-flyway</artifactId>
</dependency>
```

The same reasoning applies to other libraries declared directly. For each one, look for the corresponding `spring-boot-starter-*`.

### What breaks silently: the JSON

The same class, the same endpoint:

```json
3.5.7  {"zone":"EU","amount":3,"legacy":"1970-01-01T00:00:00.000+00:00","status":"PAID", ...}
4.2.1  {"amount":3,"legacy":"1970-01-01T00:00:00.000Z","status":"paid","zone":"EU", ...}
```

| Jackson 3 | Consequence |
|---|---|
| an enum uses `toString()` | `"PAID"` became `"paid"`: a client that compares the text **stops working** |
| fields in alphabetical order | breaks tests that compare text, and signatures over the body |
| `Date` ends in `Z`, and not in `+00:00` | the same instant, another text |

And on input, with `record In(String name, int qty)`:

| Body | 3.5.7 | 4.2.1 |
|---|---|---|
| `{"name":"a"}` | 200, `qty=0` | **400** |
| `{"name":"a","qty":null}` | 200, `qty=0` | **400** |
| `{"name":"a","qty":1,"x":2}` | 200 | 200 |

The new behavior is better: a missing number is not zero. But a client that has been omitting the field for years will get an error on the day of your deploy.

To separate the two changes, there is a property that gives back the previous behavior:

```properties
spring.jackson.use-jackson2-defaults=true
```

With it, the JSON came out identical to the one from 3.5.7, and the two inputs were accepted again. Upgrade with it on, and turn it off later, in its own deploy, after talking to those who consume the API.

### The ObjectMapper that is not there

If another library brings Jackson 2, the old `import` still compiles. The failure comes at startup:

```
Parameter 0 of constructor in demo.Web required a bean of type
'com.fasterxml.jackson.databind.ObjectMapper' that could not be found.
```

The bean is now `tools.jackson.databind.json.JsonMapper`. It is immutable: instead of changing it, configure it with `JsonMapper.builder()` or with a `JsonMapperBuilderCustomizer`. The annotations, such as `@JsonProperty`, **stayed** in `com.fasterxml.jackson.annotation`.

### A shortcut to get there in two steps

`spring-boot-starter-classic` brings all the autoconfiguration modules, as in 3.x:

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-classic</artifactId>
</dependency>
```

With it, `flyway-core` alone worked again. The jar went from 27.5 MB to 31.6 MB. For tests, there is `spring-boot-starter-test-classic`. Use them to get the application running, and then replace them with the specific starters.

### An order that works

1. The latest 3.5.x, with no deprecated API, in production.
2. 4.x with `starter-classic` and `use-jackson2-defaults=true`. The tests pass, deploy.
3. Replace `classic` with the specific starters. Deploy.
4. Turn off `use-jackson2-defaults`. Deploy, watching the 400 errors.

Each step can be undone by itself. OpenRewrite has recipes that make the mechanical changes (packages, starters, annotations). It does not see the behavior changes.

## Trade-offs

- **All at once or in steps.** All at once is less total work, and when something fails you do not know which of the changes caused it. In steps there are more deploys, each with one suspect.
- **Compatibility has an expiry date.** `classic` and the Jackson 2 defaults exist for the transition. Record a date to remove them, or they will be the obstacle in the next one.
- **Staying on 3.5 is a decision with a deadline.** After the end of support there are no free security fixes. Check the date, and work backwards from it.
- **A green suite is not enough.** In this example, everything compiled and the test passed with the enum changed. What catches it is a test on the contract:
  ```java
  assertThat(mvc.get().uri("/order")).bodyJson().isStrictlyEqualTo("order.json");
  ```

## Documentation Links

- [Do Developers Update Their Library Dependencies? (Kula et al., Empirical Software Engineering, 2017)](https://arxiv.org/abs/1709.04621) - paper
- [Spring Boot 4.0 Migration Guide](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide) - doc
- [Spring Framework 7.0 Release Notes](https://github.com/spring-projects/spring-framework/wiki/Spring-Framework-7.0-Release-Notes) - doc
- [Jackson: Migrating to Jackson 3](https://github.com/FasterXML/jackson/blob/main/jackson3/MIGRATING_TO_JACKSON_3.md) - doc
- [OpenRewrite: Spring Boot 4 Recipes](https://docs.openrewrite.org/recipes/java/spring/boot4) - doc
