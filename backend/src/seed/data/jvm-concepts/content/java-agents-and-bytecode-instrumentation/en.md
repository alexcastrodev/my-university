---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

You add `-javaagent:opentelemetry.jar` to the command, without changing a line of code, and the traces of each HTTP call and each query appear. How?

A **java agent** is a program that runs before yours and can **rewrite the classes** at the moment the JVM loads them. This is how observability tools, code coverage, some mock libraries and profilers work.

This concept writes one, in about 50 lines and with no library, using the API that the JDK gained in version 24. The goal is not for you to write yours, it is to understand what is running inside your process.

## Use Cases

- **Observability**: OpenTelemetry, and the agents of commercial tools.
- **Code coverage**: JaCoCo.
- **Tests**: Mockito uses an agent to simulate final classes.
- **Diagnosis**: finding out who calls something, in code that is not yours.

## Deep Dive

### The entrance

```java
public class TimingAgent {
    public static void premain(String prefix, Instrumentation inst) {
        inst.addTransformer(new ClassFileTransformer() {
            @Override
            public byte[] transform(ClassLoader loader, String name, Class<?> c, ProtectionDomain d, byte[] bytes) {
                if (name == null || !name.startsWith(prefix)) return null;   // null: do not change
                try { return instrument(name, bytes); }
                catch (Throwable t) { t.printStackTrace(); return null; }
            }
        });
    }

    public static void record(String method, long start) {
        System.out.printf("%s took %d ms%n", method, (System.nanoTime() - start) / 1_000_000);
    }
}
```

The JVM calls `premain` before the `main` of your application, and hands over an `Instrumentation`. From then on, each class passes through the transformer before existing: it receives the bytes, and returns others, or `null`.

### Rewriting the method

The JDK has a public API to read and write classes, `java.lang.classfile`, final since Java 24. Before, each tool carried its own library, and stopped working when a new version of Java came out.

```java
static byte[] instrument(String name, byte[] bytes) {
    var system = ClassDesc.of("java.lang.System");
    var agent = ClassDesc.of("TimingAgent");
    var nanoTime = MethodTypeDesc.of(CD_long);
    var record = MethodTypeDesc.of(CD_void, CD_String, CD_long);
    var cf = ClassFile.of();
    return cf.transformClass(cf.parse(bytes), (builder, element) -> {
        if (!(element instanceof MethodModel m) || m.code().isEmpty()
                || m.methodName().stringValue().startsWith("<")) { builder.with(element); return; }
        builder.transformMethod(m, MethodTransform.transformingCode(CodeTransform.ofStateful(() -> new CodeTransform() {
            int slot;
            @Override public void atStart(CodeBuilder b) {
                slot = b.allocateLocal(TypeKind.LONG);
                b.invokestatic(system, "nanoTime", nanoTime).lstore(slot);
            }
            @Override public void accept(CodeBuilder b, CodeElement e) {
                if (e instanceof ReturnInstruction)
                    b.ldc(name + "." + m.methodName()).lload(slot).invokestatic(agent, "record", record);
                b.with(e);
            }
        })));
    });
}
```

It does two things in each method: writes down the time at the beginning, and calls `record` before each `return`. The rest passes unchanged, with `b.with(e)`.

### Turning it on

```bash
printf 'Premain-Class: TimingAgent\n' > manifest.txt
jar cfm agent.jar manifest.txt -C classes .
java -javaagent:agent.jar=shop/ -cp app shop.Shop
```

```text
shop/Shop.price took 120 ms
shop/Shop.price took 60 ms
total 20
shop/Shop.main took 237 ms
```

The `Shop` class does not know that this exists, and was not recompiled.

### What my agent does not see

The application also calls a `pay()` method, which throws an exception. It **did not appear** in the output. I put the measurement before the `return`, and whoever leaves by an exception does not pass there. The right thing would be a `try/finally`, which in bytecode is an exception table.

It is a good example of how these tools fail: quietly, and in the case that matters most. When a trace does not have the call that you expected, suspect the agent too.

### Loading with the application already running

It is possible to put an agent into a JVM that is already running. In Java 25 it works, and warns:

```text
WARNING: A Java agent has been loaded dynamically (/tmp/agent.jar)
WARNING: Dynamic loading of agents will be disallowed by default in a future release
```

The reason is integrity: whoever manages to load an agent can change any class, including those that check passwords. With `-XX:-EnableDynamicAgentLoading`, which will be the default one day, the loading was refused. If you use Mockito and see this warning in the tests, the solution is to declare the agent in the command, with `-javaagent`.

### What it costs

- **At startup**: each class passes through the transformer. In a large application, these are seconds.
- **In memory**: the classes get bigger, and the agent has its own.
- **In each call**: little, if it measures HTTP and database. A lot, if it measures small methods. A method of 20 ns with two clock readings is no longer a method of 20 ns, and may stop being joined by the JIT.

So filter: only the packages that matter, only the borders.

## Trade-offs

- **It is code from another person with total power.** An agent sees passwords, tokens and customer data. Treat it like a dependency: fixed version, known origin, updated.
- **Two agents may conflict.** Both rewrite the same class, and the error appears in a place that has nothing to do with it. When there is a strange error, first run without them.
- **It does not work in a native image.** With GraalVM, there are no classes being loaded. See `graalvm-native-image-compilation`.
- **If the code is yours, there are simpler ways.** A Spring aspect, a filter, the Micrometer API. They are visible in the code, and testable.
- **To find what is slow, start with a profiler.** It does not change the classes: see `async-profiler-and-flame-graphs` and `java-flight-recorder`.

## Documentation Links

- [java.lang.instrument, Java 25](https://docs.oracle.com/en/java/javase/25/docs/api/java.instrument/java/lang/instrument/package-summary.html) - doc
- [JEP 484: Class-File API](https://openjdk.org/jeps/484) - doc
- [JEP 451: Prepare to Disallow the Dynamic Loading of Agents](https://openjdk.org/jeps/451) - doc
