---
version: 1.2
updatedAt: 2026-12-24
title: "Bytecode: Branching, Returns e Synchronization"
summary: "Um return dentro de um finally fez a exceção sumir sem deixar rastro. O bytecode explica isso, e também por que o == falha com textos, como um switch funciona, e o que o synchronized faz de verdade."
---
## Objective

Alguns comportamentos do Java parecem estranhos até você olhar as instruções que o compilador gerou. Por exemplo, este método lança uma exceção, e quem o chama recebe **2**:

```java
static int swallow() {
    try {
        throw new IllegalStateException("lost");
    } finally {
        return 2;            // the exception disappears
    }
}
```

Esta lição olha quatro desses casos com `javap -c`: `finally`, `==`, `switch` e `synchronized`. Se você nunca usou o `javap`, veja antes [o que há em um arquivo de classe](class-file-structure).

## Use Cases

- Entender uma exceção que some.
- Explicar por que o `==` às vezes funciona com textos.
- Ler um thread dump com `monitorenter`.

## Deep Dive

Rodei tudo com Java 25.

### `finally`: quem fala por último vence

Não existe uma instrução "finally". O compilador **copia** o código do `finally` para cada saída do `try`, inclusive a da exceção. Se esse código tem um `return`, o método acaba ali, e ninguém lança a exceção de novo.

Aqui acontece o contrário. A resposta é **1**, e não 99:

```java
static int keep() {
    int x = 1;
    try {
        return x;            // the value 1 is already kept
    } finally {
        x = 99;              // changes nothing
    }
}
```

O `return x` guarda o valor **antes** de rodar o `finally`.

A regra: nunca coloque `return` em um `finally`. O compilador avisa, com `-Xlint:finally`.

### O `==` compara o endereço

| Código | Instrução | Para dois textos iguais |
|---|---|---|
| `a == b` | `if_acmpne`: é o mesmo endereço? | `false`, se um foi criado com `new` |
| `a.equals(b)` | `invokevirtual`: chama o método | `true` |

Com `Integer` engana ainda mais:

| Comparação | Resultado |
|---|---|
| Dois `Integer` de 127, com `==` | `true` |
| Dois `Integer` de 128, com `==` | **`false`** |

O Java guarda objetos prontos de -128 a 127. Fora disso, cada um é um objeto novo. Use sempre `equals`.

### `switch`: dois jeitos

| Valores | Instrução | Como encontra |
|---|---|---|
| 1, 2, 3 | `tableswitch` | Vai direto à posição |
| 1, 1000, 100000 | `lookupswitch` | Procura em uma lista ordenada |

Com textos, ele faz em dois passos: primeiro `hashCode()`, depois `equals()`. O segundo é necessário porque textos diferentes podem ter o mesmo hash: `"Aa"` e `"BB"` dão 2112. E é por isso que um `switch` com um texto `null` lança `NullPointerException`: ele chama um método nele.

### `synchronized`: no método e no bloco

| Forma | No bytecode |
|---|---|
| `synchronized void add()` | Só uma marca, `ACC_SYNCHRONIZED`. A JVM faz o resto |
| `synchronized (lock) { }` | `monitorenter` no começo, e **dois** `monitorexit` |

Por que dois? Um é para a saída normal, e o outro para quando há uma exceção. É por isso que o `synchronized` sempre libera o lock, e com um `ReentrantLock` você mesmo precisa escrever o `finally`.

## Trade-offs

- **O bytecode não é o que roda no fim**: a JVM o traduz para código de máquina e o otimiza muito. Não o use para adivinhar o que é mais rápido: [meça](microbenchmarking-and-jmh).
- **Método ou bloco**: no método, o lock é o próprio objeto, e qualquer um de fora também pode usá-lo. Com um `lock` privado, só a sua classe pode.
- **Não escreva código pensando nas instruções**: use isto para entender, e escreva do jeito mais claro.

## Documentation Links

- [Chapter 6: The Java Virtual Machine Instruction Set — Java Virtual Machine Specification, SE 25](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-6.html) — doc
- [javap — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/javap.html) — doc
- [Mastering the Java Virtual Machine — Chapter 3 source code (Packt Publishing)](https://github.com/PacktPublishing/Mastering-the-Java-Virtual-Machine/tree/main/chapter-03) — doc
