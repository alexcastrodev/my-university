---
version: 1.0
updatedAt: 2026-12-23
title: "Processamento de anotações em tempo de compilação"
summary: "Um processador de anotações escrito do zero: ele gera um builder e recusa código errado com número de linha. E duas armadilhas reproduzidas no Java 25: o processador que não roda e só mostra 'cannot find symbol', e Lombok com MapStruct em que o build passa e o objeto sai vazio."
---
## Objective

Uma anotação sozinha não faz nada. Alguém precisa lê-la: em execução, por reflexão, ou **durante a compilação**, por um processador de anotações. O segundo jeito gera código comum, que o compilador confere e que não custa nada em execução. É como o MapStruct, o Dagger e o Micronaut funcionam, e é a porta por onde o Lombok entra.

Também serve para recusar código. O Checker Framework (Papi e colegas, 2008) usa um plug-in do compilador para acrescentar verificações aos tipos do Java, como "este valor nunca é nulo", sem mudar a linguagem.

Este concept escreve um processador pequeno, e mostra duas situações em que as ferramentas falham de um jeito confuso. As saídas vêm do Java 25.

## Use Cases

- **Gerar código repetitivo**: builders, mapeadores entre objetos, fábricas.
- **Verificar regras na compilação** que só falhariam em produção.
- **Substituir reflexão**, para inicialização mais rápida e imagens nativas.
- **Entender erros de build** com Lombok e MapStruct.

## Deep Dive

### Um processador

A anotação, que existe só no código-fonte:

```java
@Retention(RetentionPolicy.SOURCE)
@Target(ElementType.TYPE)
public @interface Builder {}
```

O processador recebe os elementos anotados e escreve um arquivo novo:

```java
@SupportedAnnotationTypes("p.Builder")
public class BuilderProcessor extends AbstractProcessor {

    @Override public SourceVersion getSupportedSourceVersion() { return SourceVersion.latestSupported(); }

    @Override
    public boolean process(Set<? extends TypeElement> annotations, RoundEnvironment round) {
        for (Element e : round.getElementsAnnotatedWith(Builder.class)) {
            if (e.getKind() != ElementKind.RECORD) {
                processingEnv.getMessager().printMessage(Diagnostic.Kind.ERROR, "@Builder is only for records", e);
                continue;
            }
            writeBuilder((TypeElement) e);   // processingEnv.getFiler().createSourceFile(...)
        }
        return true;
    }
}
```

Ele é registrado em `META-INF/services/javax.annotation.processing.Processor`. Com `@Builder record Order(int id, String customer) {}`, saiu isto:

```java
public final class OrderBuilder {
    private int id;
    public OrderBuilder id(int value) { this.id = value; return this; }
    private java.lang.String customer;
    public OrderBuilder customer(java.lang.String value) { this.customer = value; return this; }
    public Order build() { return new Order(id, customer); }
}
```

O processador não roda em execução: na pasta de saída ficam só `Order`, `OrderBuilder` e `Main`.

### Rodadas

Um arquivo gerado também pode ter anotações. Por isso o compilador trabalha em rodadas, até não aparecer nada novo:

```
round: [app.Order, app.Main]   last=false
round: [app.OrderBuilder]      last=false
round: []                      last=true
```

### Um erro com número de linha

Aplicado a uma classe comum, o processador recusa, e a mensagem aponta o lugar:

```
Bad.java:2: error: @Builder is only for records
@p.Builder class NotARecord {}
           ^
```

É a grande vantagem sobre a reflexão: o erro aparece na tela de quem programa, e não em produção.

### Armadilha 1: o processador que não rodou

Com o processador só no classpath, no Java 25:

```
Main.java:2: error: cannot find symbol
  symbol:   class OrderBuilder
```

Nenhuma menção ao processador. Até o Java 22, o `javac` rodava o que encontrasse no classpath. Desde o Java 23 não roda, porque qualquer dependência poderia executar código no seu build. Diga explicitamente quais podem rodar:

```xml
<plugin>
    <groupId>org.apache.maven.plugins</groupId>
    <artifactId>maven-compiler-plugin</artifactId>
    <configuration>
        <annotationProcessorPaths>
            <path>
                <groupId>org.mapstruct</groupId>
                <artifactId>mapstruct-processor</artifactId>
                <version>1.6.3</version>
            </path>
        </annotationProcessorPaths>
    </configuration>
</plugin>
```

No Gradle, é a configuração `annotationProcessor`. No `javac`, `-processorpath`.

### Armadilha 2: Lombok e MapStruct juntos

O MapStruct lê os getters e setters para gerar o mapeador. Se o Lombok ainda não os criou, não há o que mapear. Com os dois em `annotationProcessorPaths`:

| Configuração | Build | Resultado para id 7 e cliente "ana" |
|---|---|---|
| sem `lombok-mapstruct-binding` | **sucesso** | `0 null` |
| com `lombok-mapstruct-binding` | sucesso, com um aviso | `7 null` |
| com o binding e `@Mapping` para o nome diferente | sucesso | `7 ana` |

A primeira linha é o pior caso: compila, passa, e entrega um objeto vazio. Na segunda, um campo com nome diferente ficou de fora, e o MapStruct só avisou. Transforme o aviso em erro:

```xml
<compilerArgs>
    <arg>-Amapstruct.unmappedTargetPolicy=ERROR</arg>
</compilerArgs>
```

```
[ERROR] M.java:[5,37] Unmapped target property: "customerName".
```

### O Lombok é diferente

A API padrão só permite **criar** arquivos. O Lombok **altera** a classe que está sendo compilada, usando partes internas do compilador. Por isso ele consegue pôr um getter dentro da sua classe, e também por isso pode precisar de uma versão nova a cada versão do Java. Para portadores de dados, um `record` resolve a maioria dos casos sem ferramenta nenhuma.

## Trade-offs

- **Código gerado ou reflexão.** O gerado falha cedo, é rápido e pode ser lido no depurador. A reflexão é mais flexível, para tipos que só são conhecidos em execução.
- **O build fica mais lento.** Cada processador acrescenta rodadas. Em projetos grandes, veja se ele suporta compilação incremental no Gradle.
- **Um processador é código que roda na sua máquina.** Ele tem as mesmas permissões do build. Trate a lista como trata as dependências: poucas, e com versão fixa.
- **Não escreva um para um caso só.** Um processador precisa de testes e de manutenção a cada versão do Java. Compensa quando a repetição é grande e a regra é estável.

## Documentation Links

- [Practical Pluggable Types for Java (Papi, Ali, Correa, Perkins e Ernst, ISSTA 2008)](https://homes.cs.washington.edu/~mernst/pubs/pluggable-checkers-issta2008.pdf) - paper
- [javax.annotation.processing, Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.compiler/javax/annotation/processing/package-summary.html) - doc
- [The javac Command](https://docs.oracle.com/en/java/javase/25/docs/specs/man/javac.html) - doc
- [MapStruct Reference Guide](https://mapstruct.org/documentation/stable/reference/html/) - doc
