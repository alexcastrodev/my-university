---
version: 1.0
updatedAt: 2026-12-23
title: "Segurança contra null com JSpecify e NullAway"
summary: "O javac aceitou uma classe com seis erros de null, e o NullAway parou o build. Como ligar um pacote de cada vez, o que o Spring 7 já anotou, e o null que passou pelos dois."
---
## Objective

`String name` em Java não diz se `name` pode ser `null`. O tipo é o mesmo nos dois casos, então a resposta mora na documentação, na memória de quem escreveu, ou no `NullPointerException` em produção.

O **JSpecify** é um conjunto de quatro anotações, combinado entre Google, JetBrains, Spring, Uber e outros, que diz isso no tipo. O **NullAway** é um verificador que lê as anotações e faz o build falhar quando o código não as respeita.

Este conceito coloca os dois em um projeto Maven com Java 25, mostra seis erros que o compilador aceitou, e um que nem o verificador pegou.

## Use Cases

- **Código novo**, onde ligar custa quase nada.
- **Código antigo**, um pacote de cada vez.
- **Uma biblioteca usada por outros**: a assinatura passa a dizer o que pode faltar.
- **Projetos com Spring 7**, cuja própria API já vem anotada.

## Deep Dive

### Inverta o padrão

Escrever `@NonNull` em tudo seria insuportável. O `@NullMarked` no pacote inverte: dali em diante, **nada pode ser null**, exceto o que tem `@Nullable`.

```java
// package-info.java
@NullMarked
package shop;

import org.jspecify.annotations.NullMarked;
```

```java
public class Customers {
    record Customer(String name, @Nullable String email) {}

    private final Map<String, Customer> byId = new HashMap<>();

    @Nullable Customer find(String id) { return byId.get(id); }

    String nameOf(String id) { return find(id).name(); }              // erro 1
    int emailLength(Customer c) { return c.email().length(); }        // erro 2
    Customer create() { return new Customer(null, null); }            // erro 3
}
```

O `javac` aceita essa classe sem um aviso. Com o NullAway, o build falha:

```text
[16,47] [NullAway] dereferenced expression 'find(id)' is @Nullable
[18,51] [NullAway] dereferenced expression 'c.email()' is @Nullable
[20,45] [NullAway] passing @Nullable parameter 'null' where @NonNull is required
```

Ele também apontou um campo que ninguém inicializou, um método que devolvia `null` sem dizer, e mais um, que eu não esperava:

```java
String body(RestClient http) {
    return http.get().uri("/x").retrieve().body(String.class);
}
```

A resposta pode vir sem corpo. A equipe do Spring anotou isso na versão 7, e o verificador cruzou as duas informações.

### Como corrigir

O verificador acompanha o `if`. Depois do teste, a variável deixa de ser anulável:

```java
String nameOf(String id) {
    Customer c = find(id);
    return c == null ? "unknown" : c.name();
}
```

Para o que "nunca pode acontecer", diga: `Objects.requireNonNull(find(id), "customer " + id)`. Continua falhando, mas no lugar certo e com uma mensagem.

### Ligar no Maven

```xml
<plugin>
  <artifactId>maven-compiler-plugin</artifactId>
  <configuration>
    <compilerArgs>
      <arg>-XDcompilePolicy=simple</arg>
      <arg>--should-stop=ifError=FLOW</arg>
      <arg>-XDaddTypeAnnotationsToSymbol=true</arg>
      <arg>-Xplugin:ErrorProne -XepDisableAllChecks -Xep:NullAway:ERROR -XepOpt:NullAway:OnlyNullMarked=true</arg>
    </compilerArgs>
    <annotationProcessorPaths>
      <path>
        <groupId>com.google.errorprone</groupId>
        <artifactId>error_prone_core</artifactId>
        <version>2.54.0</version>
      </path>
      <path>
        <groupId>com.uber.nullaway</groupId>
        <artifactId>nullaway</artifactId>
        <version>0.14.4</version>
      </path>
    </annotationProcessorPaths>
  </configuration>
</plugin>
```

É preciso também a dependência `org.jspecify:jspecify`, e um arquivo `.mvn/jvm.config` com as linhas `--add-exports` que a página do Error Prone lista, porque ele usa partes internas do compilador.

`OnlyNullMarked=true` é o que permite adotar aos poucos: só os pacotes com `@NullMarked` são verificados. Tirei o `package-info.java` do exemplo, e o mesmo código compilou sem nenhum erro. Então comece por um pacote, normalmente o domínio, e avance no seu ritmo.

### O que ele não pega

**Um `null` dentro de uma lista:**

```java
List<@Nullable String> emails() { ... }

int firstEmail() { return emails().get(0).length(); }   // NullPointerException, e nenhum aviso
```

O NullAway não verifica os tipos dentro de `<...>` por padrão. Há um modo mais rígido, `JSpecifyMode=true`. Com ele, apareceu um erro na linha que monta a lista, e a linha do `firstEmail` continuou passando. A melhor solução é não colocar `null` em uma coleção: filtre antes.

**O que vem de fora.** As anotações somem quando o programa roda. `new Customer(null, null)` chamado por um código não verificado funciona normalmente, e um JSON sem o campo também. Valide na entrada, com `requireNonNull` no construtor ou Bean Validation.

**Bibliotecas sem anotações.** O verificador supõe que elas não devolvem `null`.

Os autores do NullAway olharam os erros em produção de aplicativos Android que o usam. Dos `NullPointerException` que sobraram, 64% vinham de bibliotecas não verificadas, 17% de avisos que alguém desligou, e nenhum dos atalhos que a ferramenta toma para ser rápida. Ela aumentou o tempo de build em 15%, contra 2,8 a 5,1 vezes das ferramentas anteriores.

### E o `Optional`?

Resolvem coisas diferentes. O `Optional` é para o **retorno** de um método, quando a ausência é um resultado normal e você quer encadear operações. O `@Nullable` é para o resto: campos, parâmetros, componentes de um `record`, onde o `Optional` não é recomendado. Veja `optional-correct-usage`.

Existe também o rascunho de uma mudança na própria linguagem, com `String!` e `String?`. Não tem data. O JSpecify foi desenhado pensando nisso, e as anotações de hoje devem converter bem.

## Trade-offs

- **Ligue como erro, não como aviso.** Ninguém lê avisos depois do centésimo.
- **Ele depende do interior do compilador.** Em uma versão nova do Java, o Error Prone pode levar algumas semanas para funcionar. As anotações não têm esse problema: são só anotações.
- **`@SuppressWarnings("NullAway")` é um empréstimo.** Peça um comentário explicando cada um.
- **Frameworks que preenchem campos por reflexão** fazem barulho: o campo parece não inicializado. Injete pelo construtor, e o problema some.
- **O Kotlin lê as mesmas anotações.** Em um projeto misto, o ganho é dobrado.

## Documentation Links

- [JSpecify: Nullness User Guide](https://jspecify.dev/docs/user-guide/) - doc
- [NullAway: Practical Type-Based Null Safety for Java (2019)](https://arxiv.org/abs/1907.02127) - doc
- [NullAway: installation and options](https://github.com/uber/NullAway) - doc
- [Spring Framework: Null-safety](https://docs.spring.io/spring-framework/reference/core/null-safety.html) - doc
- [JEP draft: Null-Restricted and Nullable Types](https://openjdk.org/jeps/8303099) - doc
