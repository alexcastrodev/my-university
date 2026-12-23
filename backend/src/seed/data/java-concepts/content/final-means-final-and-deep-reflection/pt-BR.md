---
version: 1.0
updatedAt: 2026-12-23
title: "Final de verdade: alteração de campos final por reflexão"
summary: "Até o Java 25, a reflexão alterava um campo final em silêncio. Do 26 em diante há um aviso, e no futuro um erro (JEP 500). Com o que já era recusado (records e static final), o campo que mostra dois valores ao mesmo tempo, e como descobrir hoje quais bibliotecas vão falhar."
---
## Objective

`final` promete que um campo é atribuído uma vez só. Por anos, essa promessa teve uma exceção: com **reflexão profunda** (`setAccessible(true)` seguido de `set`), qualquer código podia alterar um campo `final` de um objeto comum. O Java 26 começou a fechar essa porta (JEP 500): ainda funciona, mas com um aviso, e uma versão futura vai recusar.

Importa por três motivos. Para a leitura, porque se deveria poder acreditar no `final`. Para o desempenho, porque a JVM não pode tratar como constante o que pode mudar. E para a concorrência: o modelo de memória revisado do Java (Manson, Pugh e Adve, 2005) dá garantias especiais a campos `final` vistos por outras threads, que só valem se o campo não for alterado depois da construção.

As saídas vêm do Java 25 e do 27.

## Use Cases

- **Preparar uma aplicação para o Java 26 ou posterior**, descobrindo quais bibliotecas alteram campos `final`.
- **Entender o aviso novo** no log.
- **Escolher como desserializar** objetos imutáveis.
- **Entender por que um campo alterado continua mostrando o valor antigo.**

## Deep Dive

### O que era possível

```java
static class User {
    final String role;
    User(String role) { this.role = role; }
}

Field field = User.class.getDeclaredField("role");
field.setAccessible(true);
field.set(user, "admin");
```

| | Java 25 | Java 27 |
|---|---|---|
| campo `final` de uma classe comum | alterado, em silêncio | alterado, **com um aviso** |
| campo `final` de um `record` | `IllegalAccessException` | `IllegalAccessException` |
| campo `static final` | `IllegalAccessException` | `IllegalAccessException` |

Records e campos `static final` já estavam protegidos. A primeira linha é a que está mudando:

```
WARNING: Final field role in class F$User has been mutated reflectively by class F in unnamed module
WARNING: Use --enable-final-field-mutation=ALL-UNNAMED to avoid a warning
WARNING: Mutating final fields will be blocked in a future release unless final field mutation is enabled
```

### O valor que são dois valores

```java
static class User { final int max = 10; int max() { return max; } }
```

Depois de alterar `max` para 99 por reflexão:

```
pelo código       10
por reflexão      99
```

`final int max = 10` é uma constante de compilação. O compilador escreveu o `10` direto dentro do método, e o campo nem é lido. Código que depende de alterar campos `final` já não era confiável.

### Testar o futuro hoje

O comportamento que virá pode ser ligado agora:

```bash
java --illegal-final-field-mutation=deny -jar app.jar
```

```
IllegalAccessException: class F cannot set final field F$User.role, unnamed module is not allowed to mutate final fields
```

Os valores aceitos são `allow`, `warn` (o padrão no 26 e no 27), `debug` e `deny`. Com `warn` há no máximo um aviso por módulo, então o log não mostra todos os casos. O `debug` mostra todos, com o stack trace. Rode a sua suíte de testes com `deny` no Java 26 ou posterior: o que falhar é a sua lista de trabalho.

Para descobrir em uma aplicação que está rodando, sem interrompê-la, use o Flight Recorder:

```bash
java -XX:StartFlightRecording:filename=app.jfr -jar app.jar
jfr print --events jdk.FinalFieldMutation app.jfr
```

```
jdk.FinalFieldMutation {
  declaringClass = F$User
  fieldName = "role"
  stackTrace = [ F.set(Object, Class, String, Object) line: 3 ...
```

### Quem faz isso: as bibliotecas

Raramente é o seu código. O Gson 2.13 preenche objetos por reflexão. Com campos `final`, no Java 27:

| Alvo | `warn` | `deny` |
|---|---|---|
| classe comum com campos `final` | funciona, com um aviso | **falha** |
| `record` | funciona | funciona |

O record funciona porque é criado pelo construtor, com todos os valores, e ninguém altera nada depois. O Jackson 3 com um record também passou com `deny`. A solução para as suas classes de dados é a mesma: **passe os valores pelo construtor**, com um record ou um construtor anotado (`@JsonCreator`).

### Quando uma biblioteca ainda precisa

Libere só o necessário enquanto espera uma versão nova:

```bash
java --enable-final-field-mutation=ALL-UNNAMED -jar app.jar
```

`ALL-UNNAMED` libera o classpath inteiro. Com módulos, dá para nomear um só. Em um jar executável, existe o atributo de manifesto `Enable-Final-Field-Mutation`.

## Trade-offs

- **Liberar esconde o problema.** A opção silencia o aviso e mantém a dependência de um comportamento que vai acabar. Registre por que e até quando.
- **Remover o `final` para agradar uma biblioteca** troca uma garantia por conveniência. Prefira um record na borda da aplicação, convertido no objeto de domínio.
- **A serialização continua funcionando.** O mecanismo do próprio Java tem um caminho dedicado para reconstruir objetos, e ele ficou fora dessa restrição. Isso não a torna uma boa escolha: veja `serialization-risks-and-safer-alternatives`.
- **`final` não é imutabilidade.** Uma `final List` ainda pode receber elementos. O `final` protege a referência, e não o conteúdo. Veja `immutability-and-defensive-copying`.

## Documentation Links

- [The Java Memory Model (Manson, Pugh e Adve, POPL 2005)](http://rsim.cs.uiuc.edu/Pubs/popl05.pdf) - paper
- [JEP 500: Prepare to Make Final Mean Final](https://openjdk.org/jeps/500) - doc
- [Java Language Specification, Chapter 17: Threads and Locks (17.5, final Field Semantics)](https://docs.oracle.com/javase/specs/jls/se25/html/jls-17.html) - doc
