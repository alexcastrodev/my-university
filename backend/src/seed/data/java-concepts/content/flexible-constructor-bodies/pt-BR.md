---
version: 1.1
updatedAt: 2026-12-24
title: Corpos de Construtor Flexíveis
summary: "Um campo final mostrou null, embora o construtor sempre o preencha. Desde o Java 25 dá para escrever código antes do super(), o que corrige isso. O que pode e o que não pode vir antes."
---
## Objective

Até o Java 24, a primeira linha de um construtor tinha de ser `super(...)` ou `this(...)`. Isso criava um problema estranho:

```java
class Base {
    Base() { System.out.println(describe()); }
    String describe() { return "base"; }
}

class Customer extends Base {
    final String name;

    Customer(String name) {
        super();                // prints "name=null"
        this.name = name;
    }

    @Override String describe() { return "name=" + name; }
}
```

`new Customer("Ana")` imprime **`name=null`**, embora `name` seja `final` e sempre seja preenchido. A `Base` roda primeiro, chama `describe()`, e o nome ainda não chegou.

Desde o Java 25, o código pode vir **antes**:

```java
Customer(String name) {
    if (name.isBlank()) {
        throw new IllegalArgumentException("blank name");
    }
    this.name = name;
    super();                    // prints "name=Ana"
}
```

Agora ele imprime `name=Ana`.

## Use Cases

- Conferir os argumentos antes de fazer qualquer coisa.
- Preencher os campos antes de a classe de cima rodar.
- Preparar um valor de que o `super(...)` precisa, em mais de uma linha.

## Deep Dive

Rodei tudo com Java 25.

### As duas partes

| Parte | Onde | O que pode fazer |
|---|---|---|
| Antes | Acima do `super(...)` | Usar os argumentos, e preencher os próprios campos |
| Depois | Abaixo do `super(...)` | Tudo |

Se você não escrever `super(...)`, ele continua sendo chamado no começo, como sempre.

### Falhando mais cedo

No teste, a classe de cima abre uma conexão. Passei um argumento inválido:

| Onde está a conferência | Conexões abertas |
|---|---|
| Depois do `super()` | 1, à toa |
| Antes do `super()` | **0** |

### O que não pode vir antes

O objeto ainda não existe, então não pode ser usado. Compilei cada caso:

| Antes do `super()` | Compila? |
|---|---|
| `this.name = name` | Sim |
| Chamar um método `static` | Sim |
| Ler um campo: `int y = i` | Não: `cannot reference i before supertype constructor has been called` |
| Chamar um método do objeto | Não, mesmo erro |
| Passar `this` para alguém | Não, mesmo erro |
| Preencher um campo que já tem valor na declaração | Não: `cannot assign initialized field` |
| `return` | Não |

### Um `super` só, e fora de qualquer `if`

```java
if (vip) super(1); else super();   // explicit constructor invocation not allowed here
```

Calcule o valor antes, e chame uma vez: `super(vip ? 1 : 0)`.

### Antes do Java 25

O jeito era esconder a conferência em um método `static`:

```java
Customer(String name) {
    super(checked(name));
}
```

Ainda funciona, e é a saída se a sua biblioteca precisa rodar no Java 21.

## Trade-offs

- **Não corrige a causa**: um construtor que chama um método que pode ser sobrescrito é uma armadilha. Se a classe de cima é sua, tire essa chamada. Veja [composição em vez de herança](composition-over-inheritance).
- **Pouco código antes**: confira e preencha. Se o construtor precisa buscar dados, use um método que cria o objeto.
- **Exige o Java 25** para compilar **e** para rodar.

## Documentation Links

- [Flexible Constructor Bodies — Java Language Updates, Release 25](https://docs.oracle.com/en/java/javase/25/language/flexible-constructor-bodies.html) — doc
- [JEP 513: Flexible Constructor Bodies (final in JDK 25)](https://openjdk.org/jeps/513) — doc
- [JEP 447: Statements before super(...) (first preview, JDK 22)](https://openjdk.org/jeps/447) — doc
- [Constructor Body — JLS 8.8.7 (Java SE 25)](https://docs.oracle.com/javase/specs/jls/se25/html/jls-8.html#jls-8.8.7) — doc
- [Constructor Invocations — JLS 8.8.7.1 (Java SE 25)](https://docs.oracle.com/javase/specs/jls/se25/html/jls-8.html#jls-8.8.7.1) — doc
