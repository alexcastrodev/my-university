---
version: 1.1
updatedAt: 2026-12-24
title: "Bytecode: Operand Stack, Aritmética e Conversões de Tipo"
summary: Contas que dão um resultado errado sem um erro: overflow, divisão, double e casts escondidos, cada uma com o resultado real.
---
## Objective

Contas em Java podem dar um resultado errado **sem nenhum erro**. Esta lição mostra os casos mais comuns, com o resultado real de cada um, e olha o bytecode para entender por que eles acontecem.

## Use Cases

- Descobrir por que uma duração em milissegundos ficou negativa.
- Calcular com dinheiro sem perder centavos.
- Converter entre tipos sabendo o que se perde.

## Deep Dive

Rodei tudo com o JDK 25.

### Um `int` que não cabe

30 dias em milissegundos:

```java
long wrong = 30 * 24 * 60 * 60 * 1000;    // -1702967296
long right = 30L * 24 * 60 * 60 * 1000;   //  2592000000
```

A variável é `long`, mas a conta foi feita com `int`, e só o resultado final foi convertido. O bytecode mostra: `imul` multiplica `int`, `lmul` multiplica `long`. O compilador escolhe pelos **operandos**, não pela variável que recebe o resultado.

Basta o primeiro número ser `long`. Quando um erro é melhor do que um número errado, use `Math.addExact` e `Math.multiplyExact`, que lançam `integer overflow`.

### Divisão e resto

| Expressão | Resultado | Atenção |
|---|---|---|
| `7 / 2` | `3` | dois `int` dão um `int` |
| `7 / 2.0` | `3.5` | |
| `-7 % 2` | `-1` | `x % 2 == 1` falha para negativos |
| `Math.floorMod(-7, 2)` | `1` | use para índices e hashes |
| `1 / 0` | lança `ArithmeticException` | |
| `1 / 0.0` | `Infinity` | com `double`, não há erro |

### O `double` é uma aproximação

| Expressão | Resultado |
|---|---|
| `0.1 + 0.2` | `0.30000000000000004` |
| somar `0.1` dez vezes | `0.9999999999999999` |
| `Double.NaN == Double.NaN` | `false`; use `Double.isNaN` |

Para dinheiro, use centavos inteiros em um `long`, ou um `BigDecimal` criado a partir de um **texto**. O `new BigDecimal(0.1)` já começa errado: `0.1000000000000000055...`.

### Conversões que perdem dados

| Conversão | Resultado |
|---|---|
| `(byte) 200` | `-56`; recupere com `b & 0xff` |
| `(int) 3e9` | `2147483647`, o máximo |
| `(int) Double.NaN` | `0` |
| `(int) 2.9` | `2`: ele corta, e não arredonda |
| `9007199254740993L` para `double` e de volta | `...992`: mudou sem um cast |

O último acontece com ids em JSON: o JavaScript só tem `double`. Envie ids grandes como texto.

### O cast escondido no `+=`

```java
int x = 10;
x += 1.9;        // 11: a parte decimal se perdeu

short s = 1;
s += 70_000;     // 4465
```

`x = x + 1.9` não compila. `x += 1.9` compila, porque inclui um cast. O compilador do JDK 20 ou mais novo avisa com `-Xlint:lossy-conversions`.

### Como olhar o bytecode

```bash
javap -c -p Prices.class
```

A primeira letra é o tipo: `i` para `int`, `l` para `long`, `f`, `d`. `i2d` e `i2b` são conversões. Não há somas para `byte` e `short`: tudo vira `int`. Por isso `byte + byte` dá um `int`.

## Trade-offs

- **Não use `BigDecimal` para tudo.** Para medidas e estatísticas, o `double` é correto e muito mais rápido.
- **`Math.abs(Integer.MIN_VALUE)` continua negativo.** Para um índice a partir de um hash, use `Math.floorMod`.
- **O `long` também tem um fim,** mas 9 quintilhões bastam para centavos e milissegundos.

## Documentation Links

- [Chapter 6: The Java Virtual Machine Instruction Set — Java Virtual Machine Specification, SE 25](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-6.html) — doc
- [javap — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/javap.html) — doc
- [Mastering the Java Virtual Machine — Chapter 3 source code (Packt Publishing)](https://github.com/PacktPublishing/Mastering-the-Java-Virtual-Machine/tree/main/chapter-03) — doc
