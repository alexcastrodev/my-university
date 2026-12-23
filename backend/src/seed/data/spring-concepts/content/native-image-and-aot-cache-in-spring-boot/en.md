---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A Spring Boot application spends its first seconds doing the same work at every start: loading thousands of classes, deciding which auto-configurations apply, creating the beans. The result is always the same, so it can be done **before**, once.

There are three levels, each with a higher price: a cache of the JVM (**AOT cache**), the same cache with the Spring context prepared at build time, and a **native image**, without a JVM. Wimmer and others described the last one in 2019, starting from an assumption that explains all of its limits: the classes known at build time are the only ones that will exist.

This concept measures the three in the same application (web, JPA, Actuator, H2) with Spring Boot 4.2.1 and Java 25.

## Use Cases

- **Scaling with traffic**, when a new replica needs to respond quickly.
- **Functions and jobs** that start, work for a few seconds and finish.
- **Reducing memory** when there are many small services.

## Deep Dive

### The numbers

Time from the command to the first response of an endpoint that writes to and reads from the database:

| Form | First response | Memory (RSS) | Extra at build |
|---|---|---|---|
| `java -jar` | 1.9 s | 420 MB | |
| AOT cache | 0.8 to 0.9 s | 440 MB | one run, 110 MB file |
| AOT cache + Spring AOT | 0.65 s | 390 MB | the same, plus one step |
| native image | **0.14 to 0.17 s** | **174 MB** | **152 s and 10.6 GB of memory** |

The first two rows run exactly the same program. The gain of almost three times in the third comes without giving up the JVM. The fourth is another trade.

### Level 1: AOT cache

Java 24 and later save the classes already loaded and linked. Java 25 does it with one option. First extract the jar, since the cache does not work with jars inside a jar:

```bash
java -Djarmode=tools -jar app.jar extract --destination app
java -XX:AOTCacheOutput=app.aot -Dspring.context.exit=onRefresh -jar app/app.jar
java -XX:AOTCache=app.aot -jar app/app.jar
```

The second line is the training: the application starts, `spring.context.exit=onRefresh` closes it when the context is ready, and the file is written. In a container:

```dockerfile
FROM eclipse-temurin:25-jre
WORKDIR /app
COPY app/ ./
RUN java -XX:AOTCacheOutput=app.aot -Dspring.context.exit=onRefresh -jar app.jar
ENTRYPOINT ["java", "-XX:AOTCache=app.aot", "-jar", "app.jar"]
```

The training runs in the build, so it **cannot depend on the production database**. If the context connects to something when it starts, give it a training profile.

The cache is valid only for the same JVM and the same jars. With another one, the JVM warns and ignores it:

```
[warning][aot] This file is not the one used while building the AOT cache: ... size has changed
[error  ][aot] shared class paths mismatch
```

The application starts, slowly, and no one notices. Generate the cache in the same image that will run it, and watch the startup time.

### Level 2: Spring AOT

Spring can also decide at build time which beans exist, and generate code that creates them. The `process-aot` goal of the plugin does it, and `-Dspring.aot.enabled=true` uses it.

The price is that the decision **is made at build time**. A bean with `@ConditionalOnProperty("feature.x")`, and the application started with `--feature.x=true`:

| Execution | Was the bean created? |
|---|---|
| normal | yes |
| `spring.aot.enabled=true` | **no** |

No error. Conditions and profiles that change the beans have to be defined at build time. Values that the beans only read (addresses, passwords, limits) can still change.

### Level 3: native image

```bash
./mvnw -Pnative native:compile
./target/app
```

The result is a 174 MB executable, without a JVM. What was not reachable at build time does not exist. The application had an endpoint that loads a class by its name:

```
GET /reflect?c=x.Plugin
java.lang.ClassNotFoundException: x.Plugin
```

The class is in the project, and nothing uses it directly. Spring registers what it knows (controllers, entities, JSON), and most of the known libraries come with their configuration. For the rest:

```java
@Configuration
@ImportRuntimeHints(PluginHints.class)
class PluginConfig { }

class PluginHints implements RuntimeHintsRegistrar {
    @Override
    public void registerHints(RuntimeHints hints, ClassLoader loader) {
        hints.reflection().registerType(Plugin.class, MemberCategory.INVOKE_DECLARED_CONSTRUCTORS);
    }
}
```

These errors only appear **when running that path**. Tests on the JVM do not find them. Run the tests in native mode (`-PnativeTest`), at least before each release.

### What to choose

1. Is the startup time a problem? If the application starts once a week, stop here.
2. Use the AOT cache. It is the same program, with the same tools, and it is a few lines in the Dockerfile.
3. Add Spring AOT if no condition changes between environments.
4. Go to the native image if you need to start in milliseconds or if memory is what limits you, and you accept the price below.

## Trade-offs

- **The native build is slow and heavy.** Two and a half minutes and more than 10 GB for a small application. It does not fit in every CI machine, and no one waits for that on each change: develop on the JVM.
- **The JIT continues to matter.** The JVM optimizes with what it observes while running. In a long process under load, it may respond faster than the native image. Measure with your traffic, and not only the startup.
- **The tools change.** Java agents do not work in the native image, and diagnosis is different. Confirm that your monitoring supports it before.
- **Less memory does not always come along.** The AOT cache did not reduce it (440 against 420 MB). Whoever wants less memory should first look at the size of the heap and of the pools.

## Documentation Links

- [Initialize Once, Start Fast: Application Initialization at Build Time (Wimmer et al., OOPSLA 2019)](https://doi.org/10.1145/3360610) - paper
- [Spring Boot Reference: AOT Cache](https://docs.spring.io/spring-boot/reference/packaging/aot-cache.html) - doc
- [Spring Boot Reference: GraalVM Native Images](https://docs.spring.io/spring-boot/reference/packaging/native-image/index.html) - doc
- [JEP 514: Ahead-of-Time Command-Line Ergonomics](https://openjdk.org/jeps/514) - doc
