---
version: 1.0
updatedAt: 2026-12-23
title: "Tipos wrapper, autoboxing e o cache de Integer"
summary: "Por que 127 == 127 é true e 128 == 128 é false, onde o compilador converte int em Integer sem avisar, de onde vem a NullPointerException no unboxing e quanto custa o boxing em tempo e memória."
---
## Objective

`int` é um número. `Integer` é um objeto que contém um número. O compilador converte entre os dois sozinho, e na maior parte do tempo a diferença desaparece. Ela volta de três formas: comparar com `==` compara *objetos*, um `Integer` pode ser `null`, e cada objeto ocupa memória. Em *Effective Java*, Joshua Bloch dedica um item ao assunto: prefira tipos primitivos aos primitivos encaixotados.

Este concept mostra onde a conversão acontece, por que `127 == 127` é true e `128 == 128` é false, e quanto o boxing custa. Todas as saídas são do JDK 25.

## Use Cases

- **Coleções e generics**, que só aceitam objetos: `List<Integer>`, `Map<Long, String>`.
- **Um valor que pode estar ausente**, como uma coluna do banco que aceita nulo.
- **Encontrar um teste que passa com ids pequenos e falha com grandes.**
- **Reduzir alocação** em um laço que processa muitos números.
- **A prova de certificação**, em que o cache, o unboxing de `null` e o `remove(int)` são perguntas recorrentes.

## Deep Dive

### O que o compilador escreve por você

```java
Integer f() { return 1; }
int g(Integer x) { return x; }
```

O bytecode mostra as duas chamadas que você não escreveu:

```
invokestatic   Integer.valueOf:(I)Ljava/lang/Integer;    // boxing
invokevirtual  Integer.intValue:()I                      // unboxing
```

Todas as regras abaixo saem daí: boxing é `valueOf`, unboxing é uma chamada de método em uma referência.

### O cache: 127 sim, 128 não

```java
Integer a = 127, b = 127;
Integer c = 128, d = 128;
a == b;          // true
c == d;          // false
c.equals(d);     // true
```

`==` entre duas referências pergunta se são o mesmo objeto. A especificação da linguagem exige que valores de -128 a 127 sejam encaixotados no mesmo objeto, e `valueOf` mantém esses prontos. Fora dessa faixa, cada boxing pode criar outro objeto.

| Tipo | Mesmo objeto garantido |
|---|---|
| `Integer`, `Short`, `Long` | -128 a 127 |
| `Byte`, `Boolean` | todos os valores |
| `Character` | `\u0000` a `\u007f` |
| `Float`, `Double` | nenhum |

Com `Character`, `'a' == 'a'` deu `true` e `'é' == 'é'` deu `false`.

O limite superior de `Integer` pode ser aumentado com `-XX:AutoBoxCacheMax=1000`, e aí `128 == 128` vira `true`. O mesmo código pode, portanto, dar resultados diferentes em duas máquinas. **Compare wrappers com `equals`, ou faça o unboxing antes.**

Uma curiosidade que vem da mesma causa: com `c` e `d` iguais a 128, `c <= d && c >= d && c != d` é `true`. Os operadores `<=` e `>=` fazem unboxing, e `!=` entre duas referências não faz.

### Quando == faz unboxing

Se um dos lados é primitivo, o outro sofre unboxing e a comparação é numérica:

| Expressão | Resultado |
|---|---|
| `c == 128`, com `c` do tipo `Integer` | `true` |
| `l == 127`, com `l` do tipo `Long` | `true` |
| `l.equals(127)`, com `l` do tipo `Long` | **`false`** |
| `Integer == Long` | não compila |

A terceira pega muita gente. `127` é encaixotado em `Integer`, e `Long.equals` exige outro `Long`. A mesma coisa se esconde em um mapa:

```java
Map<Long, String> map = Map.of(1L, "one");
map.get(1);      // null, procura um Integer
map.get(1L);     // "one"
```

Compila porque `get` recebe `Object`.

### Unboxing de null

```java
Map<String, Integer> count = new HashMap<>();
int n = count.get("k");
```

```
NullPointerException: Cannot invoke "java.lang.Integer.intValue()"
because the return value of "java.util.Map.get(Object)" is null
```

Use `getOrDefault("k", 0)`, ou `merge("k", 1, Integer::sum)` para contar.

O operador condicional esconde o mesmo problema. Se um lado é `Integer` e o outro é `int`, o tipo da expressão inteira é `int`:

```java
Integer r = found ? lookup() : 0;     // lookup() devolve null: NullPointerException
```

Ele também mistura tipos numéricos. `Object o = true ? 1 : 2.0;` guarda `1.0`, porque o `int` é promovido a `double`.

### remove(int) e remove(Object)

```java
List<Integer> list = new ArrayList<>(List.of(10, 20, 1));
list.remove(1);                     // por índice: [10, 1]
list.remove(Integer.valueOf(1));    // por valor: [10]
```

A resolução de sobrecarga tenta primeiro sem boxing, então `remove(1)` é a versão por índice.

### O custo

```java
Long sum = 0L;                                  // o erro é o L maiúsculo
for (int k = 0; k < 100_000_000; k++) sum += k;
```

| Acumulador | Tempo (4 execuções) | Alocado |
|---|---|---|
| `Long` | 130 a 275 ms | 2.400 MB |
| `long` | 23 a 28 ms | nada |

São 24 bytes por soma, todos jogados fora. Para um milhão de números guardados, `int[]` ocupou 4 MB e `ArrayList<Integer>` ocupou 20 MB: uma referência de 4 bytes mais um objeto de 16 bytes para cada um.

Em streams, `IntStream`, `LongStream` e `DoubleStream` evitam o boxing, assim como interfaces do tipo `ToIntFunction` e `IntPredicate`.

### Construtores e synchronized

`new Integer(5)` sempre cria outro objeto e está depreciado desde o Java 9. Use `Integer.valueOf(5)`, ou só `5`.

Não use um wrapper como lock. Como o cache é compartilhado pela JVM inteira, duas classes sem relação poderiam disputar o mesmo `Integer`. O compilador avisa:

```
warning: [identity] attempt to synchronize on an instance of a value-based class
```

Os wrappers são classes baseadas em valor, e o Project Valhalla pretende transformá-los em value classes, sem identidade (veja `project-valhalla`).

## Trade-offs

- **Primitivo por padrão, wrapper quando precisar de um objeto.** Variáveis locais, contadores e campos obrigatórios são primitivos. Generics e "pode estar ausente" são os motivos para um wrapper.
- **`null` como valor é ambíguo.** Em um campo, `Integer` pode significar "não informado", o que `int` não consegue dizer. No retorno de um método, `OptionalInt` deixa isso explícito:
  ```java
  OptionalInt findAge(String name) { ... }   // quem chama precisa decidir
  ```
- **Números pequenos escondem o bug.** Um teste com id 1 passa com `==`, e a produção com id 5.000 falha. Teste com valores acima de 127, e ative a regra no seu analisador estático.
- **O custo do boxing importa em volume.** Em um laço de cem elementos ele não aparece, e o JIT remove parte dele. Meça antes de trocar `List<Integer>` por `int[]`, porque você perde a API de `List`.

## Documentation Links

- [Java Language Specification 25, capítulo 5: conversão de boxing e unboxing](https://docs.oracle.com/javase/specs/jls/se25/html/jls-5.html) - doc
- [Integer (Java SE 25 API)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Integer.html) - doc
- [JEP 390: Warnings for Value-Based Classes](https://openjdk.org/jeps/390) - doc
- Joshua Bloch, *Effective Java*, 3ª edição: "Prefer primitive types to boxed primitives" - livro
