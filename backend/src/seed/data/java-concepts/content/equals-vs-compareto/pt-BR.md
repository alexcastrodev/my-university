---
version: 1.1
updatedAt: 2026-12-24
title: equals() vs compareTo()
summary: "2.0 e 2.00 são iguais para o compareTo e diferentes para o equals. Então um HashSet guarda dois e um TreeSet guarda um. Quem usa qual, e a subtração que quebra uma ordenação."
---
## Objective

2.0 e 2.00 são iguais? Em Java, depende de a quem você pergunta:

```java
var a = new BigDecimal("2.0");
var b = new BigDecimal("2.00");

a.equals(b);                          // false: a escala é diferente
a.compareTo(b);                       // 0: o mesmo valor

new HashSet<>(List.of(a, b)).size();  // 2
new TreeSet<>(List.of(a, b)).size();  // 1
```

O `equals` pergunta "são o **mesmo**?". O `compareTo` pergunta "qual vem **primeiro**?", e 0 quer dizer "nenhum". Quase sempre os dois concordam. Quando não, uma coleção muda de tamanho conforme o tipo.

Esta lição mostra quem usa qual, e os erros mais comuns.

## Use Cases

- Comparar dinheiro sem cair na armadilha da escala.
- Escrever `compareTo` nas suas classes.
- Entender por que um item sumiu de um `TreeSet`.

## Deep Dive

Executei tudo com Java 25.

### Quem usa qual

| Usa `equals` | Usa `compareTo` ou `Comparator` |
|---|---|
| `HashMap`, `HashSet` (com `hashCode`) | `TreeMap`, `TreeSet` |
| `List.contains`, `indexOf`, `remove` | `sort`, `min`, `max` |
| `distinct()` | `sorted()`, `binarySearch` |

### O que cada um devolve

| | `equals` | `compareTo` |
|---|---|---|
| Devolve | `true` ou `false` | negativo, 0 ou positivo |
| Com `null` | `false` | `NullPointerException` |
| Existe em | todo objeto | só em quem implementa `Comparable` |

Não teste `compareTo(...) == 1`. O contrato só promete o **sinal**.

### Dinheiro

Para saber se dois valores são iguais, use `a.compareTo(b) == 0`. Para chaves de um `HashMap`, deixe a escala uniforme antes, por exemplo com `setScale(2)`.

### `double` tem regras próprias

```java
Double nan = Double.NaN;
nan == Double.NaN;                // false: como primitivo, NaN é diferente de tudo
nan.equals(Double.NaN);           // true

0.0 == -0.0;                      // true
Double.valueOf(0.0).equals(-0.0); // false
Double.compare(0.0, -0.0);        // 1
```

Os objetos precisavam de regras diferentes do `==`. Sem elas, um `NaN` nunca seria achado em um `HashSet`, e ordenar uma lista com `NaN` não funcionaria.

### Nunca subtraia para comparar

```java
Comparator<Integer> wrong = (x, y) -> x - y;
wrong.compare(Integer.MAX_VALUE, -1);   // -2147483648: diz que o máximo é menor que -1

Comparator<Integer> right = Integer::compare;
```

A subtração estoura, e o sinal se inverte. Com números pequenos funciona, e por isso passa nos testes. Ordenando listas de 200 números aleatórios assim, recebi:

`IllegalArgumentException: Comparison method violates its general contract!`

E, quando não há exceção, a ordem simplesmente sai errada.

### Faça os dois concordarem

Se o `compareTo` dá 0 só quando o `equals` dá `true`, a classe é "consistente com equals", e qualquer coleção funciona do mesmo jeito. Com records, o `equals` já está pronto, e basta comparar todos os campos:

```java
record Version(int major, int minor) implements Comparable<Version> {
    private static final Comparator<Version> ORDER =
            Comparator.comparingInt(Version::major).thenComparingInt(Version::minor);

    @Override public int compareTo(Version other) { return ORDER.compare(this, other); }
}
```

## Trade-offs

- **Um `Comparator` para uma tela não precisa concordar**: ordenar uma lista por preço está certo. O problema é usá-lo em um `TreeSet` ou `TreeMap`, onde [um empate apaga dados](tree-set).
- **O `compareTo` na classe é um só**: use-o para a ordem natural, e `Comparator` para as outras.
- **Se você escreve `equals`, escreva `hashCode`**: veja [os contratos](equals-hashcode-and-tostring-contracts).
- **Texto para pessoas**: `String.compareTo` põe "Z" antes de "a", e "é" depois de "z". Use um `Collator`.

## Documentation Links

- [Comparable (Java SE 25 API)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Comparable.html) (doc)
- [Object.equals (Java SE 25 API)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Object.html#equals(java.lang.Object)) (doc)
- [BigDecimal (Java SE 25 API)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/math/BigDecimal.html) (doc)
- [Question 402: equals vs compareTo (YouTube Short)](https://youtube.com/shorts/bsB3rAGONI8) (video)
