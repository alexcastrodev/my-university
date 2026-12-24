---
version: 1.2
updatedAt: 2026-12-24
title: "Essenciais do java.lang: Comparable, AutoCloseable, StackWalker, ProcessBuilder"
summary: "Um programa chamou outro e ficou preso para sempre, porque ninguém lia o que ele escrevia. Como rodar comandos com ProcessBuilder, fechar recursos na ordem certa, ordenar os seus tipos, e descobrir quem chamou um método."
---
## Objective

O pacote `java.lang` está sempre disponível, sem `import`. Esta lição mostra quatro tipos dele que resolvem problemas do dia a dia:

| Tipo | Para |
|---|---|
| `ProcessBuilder` | Rodar outro programa |
| `AutoCloseable` | Fechar coisas sem esquecer |
| `Comparable` | Dizer a ordem natural de um tipo |
| `StackWalker` | Saber quem chamou um método |

O primeiro tem a pior armadilha. Rodei um comando que escreve 5 MB, e esperei que ele terminasse sem ler nada: **ele nunca terminou**.

## Use Cases

- Chamar o `git`, o `ffmpeg` ou um script de dentro do Java.
- Fechar arquivos, conexões e os seus próprios recursos.
- Fazer um tipo seu funcionar com `sort` e `TreeSet`.

## Deep Dive

Rodei tudo com Java 25.

### Rodando um comando

```java
var process = new ProcessBuilder("git", "log", "--oneline")
        .redirectErrorStream(true)      // errors together with the output
        .start();

String output = new String(process.getInputStream().readAllBytes());
int code = process.waitFor();           // 0 means that it worked
```

**Leia primeiro, e espere depois.** O que o comando escreve fica em um espaço de tamanho limitado até você ler. Quando ele enche, o comando para e espera por você, enquanto você espera por ele. O tamanho depende do sistema: o Linux costuma ter 64 KB, e no meu teste couberam cerca de 1 MB. É por isso que isso pode funcionar na sua máquina e travar em produção.

Se você não quer a saída, jogue-a fora com `redirectOutput(Redirect.DISCARD)`.

### Com limite de tempo

```java
if (!process.waitFor(10, TimeUnit.SECONDS)) {
    process.destroyForcibly();
}
```

Sem isso, um comando travado prende a sua thread para sempre.

### Nunca monte o comando com texto de fora

```java
String file = "x; echo INVADED";      // came from the user

new ProcessBuilder("echo", file);              // prints: x; echo INVADED
new ProcessBuilder("sh", "-c", "echo " + file); // runs the second command
```

Rodei os dois. Na forma de lista, o texto é só um argumento. Com `sh -c`, o usuário roda o que quiser no seu servidor.

### Fechando sem esquecer

```java
class Connection implements AutoCloseable {
    @Override public void close() { System.out.println("closed"); }
}

try (var c = new Connection()) {
    use(c);
}   // closed, even with an exception
```

Qualquer classe com `AutoCloseable` funciona no `try`. Abri `a` e depois `b`, e fiz o corpo **e** os dois `close()` falharem:

1. O `b` fecha primeiro, e o `a` depois: a ordem contrária.
2. A exceção que sai é a do corpo.
3. As outras duas ficam em `getSuppressed()`. Nada se perde.

### A ordem natural

```java
record Version(int major, int minor) implements Comparable<Version> {
    @Override public int compareTo(Version other) {
        return Comparator.comparingInt(Version::major)
                .thenComparingInt(Version::minor)
                .compare(this, other);
    }
}
```

Nunca escreva `return this.major - other.major`: com números grandes, a subtração estoura e a ordem sai errada. Veja [equals e compareTo](equals-vs-compareto).

### Quem me chamou?

```java
static String whoCalled() {
    return StackWalker.getInstance()
            .walk(frames -> frames.skip(1).findFirst())
            .map(f -> f.getClassName() + "." + f.getMethodName())
            .orElse("nobody");
}
```

Serve para logs e diagnóstico. O jeito comum, criar uma exceção para ler a pilha dela, copia a pilha **inteira**. O `StackWalker` para no primeiro:

| Profundidade da pilha | `StackWalker` | `new Throwable()` |
|---|---|---|
| 10 | 0,8 µs | 3,4 µs |
| 200 | **0,7 µs** | 20 µs |

## Trade-offs

- **Um comando ou uma biblioteca**: cada comando é um processo novo, e precisa estar instalado no servidor. Se existe uma biblioteca Java, prefira-a.
- **Uma ordem natural por tipo**: se há várias igualmente boas, não implemente `Comparable`. Passe um `Comparator` para quem ordena.
- **O `close()` pode ser chamado duas vezes**: faça com que a segunda não faça nada.
- **Código que muda de comportamento conforme quem chamou é uma surpresa**: use o `StackWalker` só para informar.

## Lab

Neste lab você recebe três classes pequenas com os métodos vazios e deve completá-las para que dois contratos de `java.lang` funcionem de verdade: `Comparable`, que dá a um tipo uma ordem natural, e `AutoCloseable`, que o torna utilizável em try-with-resources. A ideia central é ver que implementar a interface não basta: o contrato (sinal do `compareTo`, `close()` idempotente) é o que faz o resto da plataforma, como `sort` e `try`, funcionar com o seu tipo.

**O cenário**

Valores monetários precisam ser ordenados e conexões de um pool precisam ser fechadas com segurança. O concept cobre também `StackWalker` e `ProcessBuilder`, mas este lab foca nos dois pedaços mais fáceis de testar.

- `Money.java`: guarda uma moeda (`currency`) e um valor em centavos (`amountCents`) e declara `Comparable<Money>`. `equals`, `hashCode` e `toString` já estão prontos.
- `PooledConnection.java`: declara `AutoCloseable`, tem um `id` e um estado de fechada ou não.
- `ConnectionUtils.java`: junta os dois, ordenando listas de `Money` e (no desafio) usando uma conexão com garantia de fechamento.

**O que você vai fazer, passo a passo**

1. **Dar ordem natural ao dinheiro (TODO-00).** Em `Money.compareTo()`, compare apenas por `amountCents`, ignorando a moeda neste exercício. Devolva negativo, zero ou positivo como o `Comparable` exige. A dica é `Long.compare(a, b)`, que evita o risco de overflow de uma subtração.
2. **Implementar o estado da conexão (TODO-01 e TODO-02).** `isClosed()` devolve se a conexão já foi fechada. `close()` marca como fechada e precisa ser seguro chamar duas vezes, sem lançar exceção. Isso importa porque o try-with-resources e o código do chamador podem acabar fechando o mesmo recurso.
3. **Ordenar sem mutar (TODO-03).** Em `ConnectionUtils.sortedByAmount()`, devolva uma lista NOVA com os mesmos objetos `Money` em ordem crescente pela ordem natural, sem alterar a lista recebida.

**Como saber que terminou**

`mvn test` fica todo verde. Você deve conseguir explicar por que `compareTo` e `equals` aqui são diferentes (um ignora a moeda, o outro não) e por que fechar duas vezes não pode falhar.

**Desafios opcionais**

- **TODO-04:** implemente `ConnectionUtils.openAndUse()` com try-with-resources: pegue a conexão do `Supplier`, passe ao `Consumer` e garanta que ela seja fechada mesmo se a ação lançar.

**Pré-requisitos:** sintaxe básica de Java e familiaridade com generics.

**Como rodar:** clone o repositório, entre em `java-concepts/java-lang-essential-utility-types` e rode `mvn test` (ou, da raiz, `mvn -pl java-concepts/java-lang-essential-utility-types test`). Os métodos pendentes lançam `UnsupportedOperationException("Not implemented yet.")` e trazem um comentário `TODO-NN`, então os testes vermelhos mostram o que falta.

## Documentation Links

- [Comparable — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Comparable.html) — doc
- [AutoCloseable — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/AutoCloseable.html) — doc
- [Closeable — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/io/Closeable.html) — doc
- [StackWalker — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/StackWalker.html) — doc
- [ProcessBuilder — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/ProcessBuilder.html) — doc
- [Process — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Process.html) — doc
