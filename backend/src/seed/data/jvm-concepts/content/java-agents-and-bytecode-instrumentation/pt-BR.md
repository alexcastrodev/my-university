---
version: 1.0
updatedAt: 2026-12-23
title: "Java agents e instrumentação de bytecode"
summary: "Como o OpenTelemetry mede cada chamada sem mudar uma linha sua. Um agent em 50 linhas, só com o JDK, a chamada que ele deixou de ver, e o aviso que o Java 25 dá ao carregar um em execução."
---
## Objective

Você acrescenta `-javaagent:opentelemetry.jar` ao comando, sem mudar uma linha de código, e aparecem os traces de cada chamada HTTP e de cada consulta. Como?

Um **java agent** é um programa que roda antes do seu e pode **reescrever as classes** no momento em que a JVM as carrega. É assim que funcionam ferramentas de observabilidade, cobertura de código, algumas bibliotecas de mock e profilers.

Este conceito escreve um, em cerca de 50 linhas e sem biblioteca, com a API que o JDK ganhou na versão 24. O objetivo não é você escrever o seu, é entender o que está rodando dentro do seu processo.

## Use Cases

- **Observabilidade**: OpenTelemetry, e os agents de ferramentas comerciais.
- **Cobertura de código**: JaCoCo.
- **Testes**: o Mockito usa um agent para simular classes finais.
- **Diagnóstico**: descobrir quem chama algo, em um código que não é seu.

## Deep Dive

### A entrada

```java
public class TimingAgent {
    public static void premain(String prefix, Instrumentation inst) {
        inst.addTransformer(new ClassFileTransformer() {
            @Override
            public byte[] transform(ClassLoader loader, String name, Class<?> c, ProtectionDomain d, byte[] bytes) {
                if (name == null || !name.startsWith(prefix)) return null;   // null: não mudar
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

A JVM chama o `premain` antes do `main` da sua aplicação, e entrega um `Instrumentation`. Dali em diante, cada classe passa pelo transformador antes de existir: ele recebe os bytes, e devolve outros, ou `null`.

### Reescrever o método

O JDK tem uma API pública para ler e escrever classes, `java.lang.classfile`, final desde o Java 24. Antes, cada ferramenta levava a sua própria biblioteca, e parava de funcionar quando saía uma versão nova do Java.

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

Ele faz duas coisas em cada método: anota a hora no começo, e chama `record` antes de cada `return`. O resto passa sem mudança, com `b.with(e)`.

### Ligar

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

A classe `Shop` não sabe que isso existe, e não foi recompilada.

### O que o meu agent não vê

A aplicação também chama um método `pay()`, que lança uma exceção. Ele **não apareceu** na saída. Pus a medição antes do `return`, e quem sai por uma exceção não passa por ali. O certo seria um `try/finally`, que em bytecode é uma tabela de exceções.

É um bom exemplo de como essas ferramentas falham: caladas, e no caso que mais importa. Quando um trace não tiver a chamada que você esperava, desconfie também do agent.

### Carregar com a aplicação já rodando

É possível colocar um agent em uma JVM que já está rodando. No Java 25 funciona, e avisa:

```text
WARNING: A Java agent has been loaded dynamically (/tmp/agent.jar)
WARNING: Dynamic loading of agents will be disallowed by default in a future release
```

O motivo é integridade: quem consegue carregar um agent pode mudar qualquer classe, inclusive as que conferem senhas. Com `-XX:-EnableDynamicAgentLoading`, que um dia será o padrão, a carga foi recusada. Se você usa Mockito e vê esse aviso nos testes, a solução é declarar o agent no comando, com `-javaagent`.

### Quanto custa

- **Na partida**: cada classe passa pelo transformador. Em uma aplicação grande, são segundos.
- **Na memória**: as classes ficam maiores, e o agent tem as dele.
- **Em cada chamada**: pouco, se ele mede HTTP e banco. Muito, se mede métodos pequenos. Um método de 20 ns com duas leituras do relógio não é mais um método de 20 ns, e pode deixar de ser embutido pelo JIT.

Então filtre: só os pacotes que importam, só as fronteiras.

## Trade-offs

- **É código de outra pessoa com poder total.** Um agent vê senhas, tokens e dados de clientes. Trate como uma dependência: versão fixa, origem conhecida, atualizado.
- **Dois agents podem brigar.** Os dois reescrevem a mesma classe, e o erro aparece em um lugar que não tem nada a ver. Diante de um erro estranho, primeiro rode sem eles.
- **Não funciona em imagem nativa.** Com o GraalVM, não há classes sendo carregadas. Veja `graalvm-native-image-compilation`.
- **Se o código é seu, há jeitos mais simples.** Um aspecto do Spring, um filtro, a API do Micrometer. Ficam visíveis no código, e dá para testar.
- **Para achar o que está lento, comece por um profiler.** Ele não muda as classes: veja `async-profiler-and-flame-graphs` e `java-flight-recorder`.

## Documentation Links

- [java.lang.instrument, Java 25](https://docs.oracle.com/en/java/javase/25/docs/api/java.instrument/java/lang/instrument/package-summary.html) - doc
- [JEP 484: Class-File API](https://openjdk.org/jeps/484) - doc
- [JEP 451: Prepare to Disallow the Dynamic Loading of Agents](https://openjdk.org/jeps/451) - doc
