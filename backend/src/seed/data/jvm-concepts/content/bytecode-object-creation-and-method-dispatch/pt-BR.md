---
version: 1.1
updatedAt: 2026-12-24
title: "Bytecode: Criação de Objetos, Acesso a Campos e Despacho de Métodos"
summary: Qual método roda quando há herança, por que um campo final pode estar null em um construtor e como ler as instruções no javap.
---
## Objective

Quando você escreve `x.describe()`, qual método roda? O do tipo da variável ou o do objeto real? A resposta muda para métodos, campos, `static` e sobrecargas. Esta lição mostra cada caso e um erro que aparece quando um construtor chama um método.

## Use Cases

- Descobrir por que um campo `final` está `null` em um construtor.
- Entender por que um campo ou um método `static` "ignorou" a subclasse.
- Ler a saída do `javap`.

## Deep Dive

Rodei tudo com o JDK 25.

### O `new` é feito em dois passos

```
new           Child          // reserva a memória, com tudo em zero
dup
invokespecial Child."<init>" // roda o construtor
```

Entre os dois passos, o objeto existe, mas os campos valem `null`, `0` e `false`.

### A armadilha do construtor

```java
class Parent {
  String name = "parent";

  Parent() {
    System.out.println(describe());
  }

  String describe() {
    return "parent";
  }
}

class Child extends Parent {
  String name = "child";
  final List<String> items = new ArrayList<>();
  int size = 5;

  @Override
  String describe() {
    return "items=" + items + " size=" + size;
  }
}
```

`new Child()` mostrou:

```
items=null size=0
```

O construtor de `Parent` roda **antes** de os campos de `Child` receberem os valores. Mas o método chamado já é o de `Child`. Até um `final` aparece como `null`.

A regra: em um construtor, só chame métodos que são `private`, `static` ou `final`.

### Quem escolhe o método

Com `Parent x = new Child()`:

| O que você usa | Quem decide | Resultado |
|---|---|---|
| método normal, `x.describe()` | o **objeto** real | o de `Child` |
| campo, `x.name` | o tipo da **variável** | `"parent"` |
| método `static`, `x.create()` | o tipo da **variável** | o de `Parent` |
| método `private` | a classe onde a chamada está escrita | não vê o `Child` |

Por isso os campos devem ser `private`: com um método, a subclasse pode mudar a resposta.

### A sobrecarga é decidida na compilação

```java
static String type(Object o) { return "Object"; }
static String type(String s) { return "String"; }

Object value = "text";
type(value);   // "Object"
```

O objeto é uma `String`, mas o compilador só vê a variável, que é `Object`. Dê nomes diferentes a métodos que fazem coisas diferentes.

### As instruções

| Instrução | Usada para |
|---|---|
| `invokevirtual` | método normal de uma classe |
| `invokeinterface` | método de uma interface |
| `invokestatic` | `static` |
| `invokespecial` | construtor e `super.method()` |
| `invokedynamic` | lambda, `String::length` e texto com `+` |

### Um array verifica na hora de guardar

```java
Object[] values = new String[1];
values[0] = 1;   // ArrayStoreException: java.lang.Integer
```

Compila e falha ao rodar. Com `List<Object> values = new ArrayList<String>()`, o erro aparece na compilação. É mais um motivo para preferir listas.

## Trade-offs

- **Não evite métodos normais por desempenho.** O JIT remove quase todo o custo (veja `jit-tiered-compilation`).
- **Use `@Override` sempre.** Sem ele, um erro no nome cria um método novo, e ninguém avisa.
- **Prefira composição.** A maioria dessas armadilhas só existe com herança.

## Documentation Links

- [Chapter 6: The Java Virtual Machine Instruction Set — Java Virtual Machine Specification, SE 25](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-6.html) — doc
- [javap — Java SE 25 Tool Specifications](https://docs.oracle.com/en/java/javase/25/docs/specs/man/javap.html) — doc
- [Mastering the Java Virtual Machine — Chapter 3 source code (Packt Publishing)](https://github.com/PacktPublishing/Mastering-the-Java-Virtual-Machine/tree/main/chapter-03) — doc
