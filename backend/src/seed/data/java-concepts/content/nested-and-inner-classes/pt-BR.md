---
version: 1.1
updatedAt: 2026-12-24
title: Classes Aninhadas e Internas
summary: "Um objeto de poucos bytes manteve 10 MB na memória, porque faltava a palavra static. Os quatro tipos de classe dentro de classe, o que cada um segura, e qual escolher."
---
## Objective

O Java permite uma classe dentro de outra. A diferença entre os tipos parece um detalhe, mas um deles **segura o objeto de fora**. Criei 10 relatórios de 10 MB, guardei só um objeto pequeno de cada um, e pedi a memória de volta:

| O objeto pequeno é | Relatórios que ficaram na memória |
|---|---|
| De uma classe interna que usa o relatório | **10: 100 MB** |
| De uma classe `static` | 0 |

A diferença é uma palavra. A regra desta lição: **escreva `static`, a menos que precise do objeto de fora**.

## Use Cases

- Um tipo pequeno que só faz sentido junto de outro, como o nó de uma lista.
- Entender por que a memória não diminui.
- Escolher entre lambda, classe anônima e `record`.

## Deep Dive

Rodei tudo com Java 25.

### Com e sem `static`

```java
class Report {
    private final byte[] data = new byte[10_000_000];
    private String title = "Sales";

    class Line {                     // inner: holds on to the Report
        String heading() { return title; }
    }

    static class Total {             // static nested: is on its own
        final String title;
        Total(String title) { this.title = title; }
    }
}
```

A `Line` usa o `title` do relatório. Para isso, o Java coloca nela um campo escondido, o `this$0`, que aponta para o `Report`. Enquanto a `Line` existir, o `Report` também existe, com os seus 10 MB.

Para criar cada uma:

```java
var report = new Report();
Report.Line line = report.new Line();          // needs a report
Report.Total total = new Report.Total("Sales"); // does not
```

Se a classe interna não usa nada de fora, o compilador atual tira o campo escondido, e o relatório foi liberado no meu teste. Não conte com isso: uma linha de código a mais traz o campo de volta.

### Uma lambda faz o mesmo

```java
Supplier<String> heading() {
    return () -> title;          // holds on to the whole object
}

Supplier<String> lightHeading() {
    var copy = title;
    return () -> copy;           // holds only the text
}
```

Com a primeira, os 10 relatórios ficaram na memória. Com a segunda, nenhum. Isso importa quando a lambda **vive muito tempo**: em um cache, em uma lista de listeners, em uma tarefa agendada.

### Os quatro tipos

| Tipo | Onde | Segura o objeto de fora? |
|---|---|---|
| Aninhada estática | Na classe, com `static` | Não |
| Interna | Na classe, sem `static` | Sim, se o usa |
| Local | Dentro de um método | Sim, se o usa |
| Anônima | No meio de uma expressão | Sim, se o usa |

Classes locais e anônimas podem usar as variáveis do método, desde que elas nunca mudem. Se mudarem, não compila: `must be final or effectively final`.

### Classe anônima ou lambda?

```java
class Screen {
    String name = "screen";

    void test() {
        Runnable anonymous = new Runnable() {
            String name = "anonymous";
            public void run() { System.out.println(this.name); }   // anonymous
        };
        Runnable lambda = () -> System.out.println(this.name);     // screen
        anonymous.run();
        lambda.run();
    }
}
```

O `this` muda de sentido: na classe anônima, é o objeto anônimo. Na lambda, é o objeto de fora.

Use uma lambda quando a interface tem só um método para escrever. Use uma classe anônima quando há dois ou mais, ou quando você precisa de um campo.

### Só para dados, use `record`

Um `record` dentro de uma classe é sempre `static`, e já vem com construtor e `equals`: `record Total(String title, int cents) {}`.

## Trade-offs

- **Dentro ou em outro arquivo**: dentro, ela diz "isto só existe por causa daquilo". Se outros começarem a usá-la, tire-a de lá.
- **A interna tem o seu lugar**: um iterador que percorre a própria coleção precisa dela, e vive pouco.
- **Mais de um nível é difícil de ler**: uma classe dentro de uma classe dentro de uma classe pede um arquivo próprio.

## Documentation Links

- [Inner Classes and Enclosing Instances — JLS 8.1.3 (Java SE 25)](https://docs.oracle.com/javase/specs/jls/se25/html/jls-8.html#jls-8.1.3) — doc
- [Local Class and Interface Declarations — JLS 14.3 (Java SE 25)](https://docs.oracle.com/javase/specs/jls/se25/html/jls-14.html#jls-14.3) — doc
- [Anonymous Class Declarations — JLS 15.9.5 (Java SE 25)](https://docs.oracle.com/javase/specs/jls/se25/html/jls-15.html#jls-15.9.5) — doc
- [Nested Classes — The Java Tutorials](https://docs.oracle.com/javase/tutorial/java/javaOO/nested.html) — doc
- [Lambda Expressions — The Java Tutorials](https://docs.oracle.com/javase/tutorial/java/javaOO/lambdaexpressions.html) — doc
- [JEP 395: Records — relaxed static members in inner classes, local records](https://openjdk.org/jeps/395) — doc
