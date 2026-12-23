---
version: 1.0
updatedAt: 2026-12-23
title: "Arquivos-fonte compactos, main de instância e import de módulo"
summary: "O primeiro programa Java virou um método só: as regras finais do Java 25 para arquivos sem classe, qual main o launcher escolhe, por que println sozinho não compila e como resolver os nomes ambíguos que import module cria."
---
## Objective

Por quase 30 anos, o primeiro programa Java precisou de uma classe, de `public static void`, de um array de `String` e de `System.out`, tudo antes de imprimir uma linha. Nada disso é sobre o problema. Em "Growing a Language" (1999), Guy Steele defendeu que uma linguagem deve começar pequena e poder crescer com quem a usa. O Java 25 aplica a ideia ao primeiro programa: ele começa como um método, e cresce até uma aplicação completa sem que nenhuma linha seja jogada fora.

Dois recursos finais do Java 25 tornam isso possível. A **JEP 512** traz os arquivos-fonte compactos e os métodos `main` de instância. A **JEP 511** traz `import module`, que importa todos os pacotes que um módulo exporta. Este concept cobre as regras dos dois, inclusive os erros de compilação que eles criam, todos reproduzidos no JDK 25.

## Use Cases

- **Ensinar e aprender**, apresentando `class`, `static` e `public` quando forem necessários.
- **Scripts e ferramentas pequenas**, executados direto do fonte com `java Tool.java`.
- **Experimentar uma API** em um arquivo, sem projeto de build.
- **A prova de certificação do Java 25**, em que as regras de inicialização e de import são material natural de questão.

## Deep Dive

### O menor programa

```java
void main() {
    IO.println("Hello");
}
```

```
$ java Hello.java
Hello
```

O arquivo não declara nenhuma classe, então o compilador cria uma. O `javap` mostra:

```
final class Hello {
  Hello();
  void main();
}
```

Ela é `final`, fica no pacote sem nome e estende `Object`. Campos, métodos, records e outros tipos declarados no arquivo viram membros dela:

```java
int n = 0;
int next() { return ++n; }
record P(int x) {}

void main() {
    next();
    IO.println(next() + " " + new P(3));   // 2 P[x=3]
}
```

Um arquivo-fonte compacto não pode ter `package`:

```
error: compact source file should not have package declaration
```

### Qual main o launcher escolhe

`main` não precisa mais ser `public`, nem `static`, nem receber argumentos. Quando há escolha, o launcher procura primeiro `main(String[])` e só depois `main()`:

| A classe tem | Executa |
|---|---|
| `void main(String[] a)` e `void main()` | o que tem `String[]` |
| `static void main()` e `void main(String[] a)` | o que tem `String[]`, mesmo sendo de instância |
| só `private void main()` | erro |

Se o método escolhido é de instância, o launcher cria o objeto com o construtor sem parâmetros. Sem ele, falha:

```
error: can't find no argument constructor in class: Ctor
error: can't find main(String[]) or main() method in class: Priv
```

Essas regras valem para qualquer classe, não só para arquivos compactos.

### A classe IO

`java.lang.IO` tem `print`, `println` e `readln`. Como está em `java.lang`, não precisa de import, mas o nome `IO` é obrigatório:

```java
void main() { println("Hello"); }     // error: cannot find symbol
```

Em previews anteriores, `println` sozinho funcionava. Na versão final não funciona, e muitos exemplos na internet estão desatualizados. Para escrever assim, peça: `import static java.lang.IO.println;`.

### Imports automáticos, só em arquivos compactos

Um arquivo compacto se comporta como se começasse com `import module java.base;`. `List`, `Path`, `Collectors` e `Duration` simplesmente funcionam:

```java
void main() {
    String name = IO.readln("Name? ");
    IO.println(List.of("Hello", name).stream().collect(Collectors.joining(", ")));
}
```

Assim que você escreve `class` em volta do código, isso acaba: `List` vira `cannot find symbol`, e o import precisa ser escrito.

### import module

```java
import module java.base;
import module java.sql;
```

Uma linha importa, sob demanda, todos os pacotes que o módulo exporta, mais os dos módulos que ele requer *transitivamente*. O seu código não precisa ser um módulo.

Duas surpresas:

- **`import module java.sql` não traz `List`.** Todo módulo depende de `java.base`, mas essa dependência não é transitiva. Em uma classe normal, importe `java.base` também.
- **`import module java.se` pode precisar de uma opção.** Em um arquivo executado do fonte, o resultado foi `error: unnamed module does not read: java.se`, e `--add-modules java.se` resolveu.

### Nomes ambíguos

Quanto mais pacotes você importa, mais nomes colidem:

```java
import module java.base;
import module java.desktop;

List<String> l = List.of("x");
```

```
error: reference to List is ambiguous
  both class java.awt.List in java.awt and interface java.util.List in java.util match
```

O mesmo acontece com `Date`, entre `java.base` e `java.sql`. E existe uma colisão dentro do próprio `java.base`, que por isso aparece em um arquivo compacto sem nenhum import:

```
void main() { X509Certificate c = null; }
error: reference to X509Certificate is ambiguous
  both class javax.security.cert.X509Certificate ... and class java.security.cert.X509Certificate ... match
```

O import mais específico vence. Qualquer um destes resolve o primeiro exemplo:

```java
import java.util.List;   // um tipo: o mais específico
import java.util.*;      // um pacote: ainda vence um módulo
```

A ordem é: tipo único, depois pacote, depois módulo.

### Fazendo o programa crescer

- **Mais de um arquivo.** `java App.java` compila os outros arquivos de que precisa no mesmo diretório, sem build.
- **Virar uma classe.** Envolva o código em `class App { ... }`, acrescente os imports e, se quiser, `package`. Os métodos não mudam.
- **Tempo de inicialização.** O launcher de fonte compila a cada execução. Para o `Hello`, a mediana de 9 execuções foi 197 ms a partir do fonte e 20 ms a partir da classe compilada. Compile o que você executa com frequência.

## Trade-offs

- **Menos cerimônia, menos sinais.** Em um script de um arquivo, o nome da classe e o `static` eram ruído. Em uma aplicação são informação, e a forma compacta não economiza nada.
- **`import module` é cômodo em um script e discutível em uma base grande.** Quem lê não sabe de onde veio um tipo, e uma classe nova em um módulo pode tornar um nome ambíguo quando o JDK é atualizado:
  ```java
  import module java.base;      // script, protótipo, aula
  import java.util.List;        // código de produção de vida longa
  ```
- **A classe implícita não é uma API.** Não use o nome dela em outros arquivos. Quando algo mais precisar chamar o código, declare a classe.
- **`IO` é para o console.** Não tem níveis, destino nem formato. Em um serviço, use um logger.
- **Ferramentas antigas não entendem.** Um linter, formatador ou IDE anterior ao Java 25 acusa erro de sintaxe em um arquivo sem classe.

## Documentation Links

- [JEP 512: Compact Source Files and Instance Main Methods](https://openjdk.org/jeps/512) - doc
- [JEP 511: Module Import Declarations](https://openjdk.org/jeps/511) - doc
- [Growing a Language (Steele, 1999)](https://doi.org/10.1023/A:1010085415024) - paper
- [java.lang.IO (Java SE 25 API)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/IO.html) - doc
