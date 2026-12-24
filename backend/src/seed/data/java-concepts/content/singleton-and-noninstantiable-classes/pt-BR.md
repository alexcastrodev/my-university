---
version: 1.1
updatedAt: 2026-12-24
title: Singletons e Classes Utilitárias Não Instanciáveis
summary: "Uma classe feita para ter um só objeto acabou com 20 deles, um para cada thread. Os jeitos de escrever um singleton que não falham, e por que, em um projeto com Spring, você quase nunca precisa escrever um."
---
## Objective

Um **singleton** é uma classe que deve ter um só objeto no programa inteiro. Este é o jeito que quase todo mundo escreve na primeira vez:

```java
class Config {
    private static Config instance;

    static Config get() {
        if (instance == null) {          // several threads can enter here together
            instance = new Config();
        }
        return instance;
    }
}
```

Fiz 20 threads chamarem `get()` ao mesmo tempo, com um construtor que demora 2 ms:

| | Objetos criados |
|---|---|
| Esperado | 1 |
| Aconteceu | **20** |

Esta lição mostra dois jeitos que não falham, e quando não usar nenhum.

## Use Cases

- Uma configuração lida uma vez e usada em todo lugar.
- Entender código antigo cheio de `getInstance()`.
- Uma classe só com métodos `static`, que ninguém deve criar.

## Deep Dive

Rodei tudo com Java 25.

### Com `enum`: o mais simples

```java
enum Config {
    INSTANCE;

    private final Map<String, String> values = new ConcurrentHashMap<>();

    String get(String key) { return values.get(key); }
}
```

O Java garante um só objeto de cada valor de um `enum`, qualquer que seja o número de threads.

### Com uma classe dentro: criado só quando usado

```java
class Config {
    private Config() {}

    private static class Holder {
        static final Config INSTANCE = new Config();
    }

    static Config get() { return Holder.INSTANCE; }
}
```

O Java só carrega a `Holder` na primeira chamada a `get()`, e faz isso uma vez, mesmo com várias threads. No teste: 0 objetos antes da primeira chamada, e 1 depois dela, com 20 threads.

Se o objeto é barato, mais simples ainda: `static final Config INSTANCE = new Config();`.

### Alguém consegue criar um segundo?

Tentei de dois jeitos:

| Ataque | Classe comum | `enum` |
|---|---|---|
| Reflexão no construtor privado | **Criou outro** | `Cannot reflectively create enum objects` |
| Gravar e ler com a serialização do Java | **Criou outro** | O mesmo objeto |

Em um programa comum, ninguém faz isso com você. Se a classe for `Serializable`, use o `enum`.

### Com Spring, você não escreve um

Um `@Service` ou `@Component` já tem um só objeto por aplicação, e o Spring o cria e o entrega. A vantagem está no teste: você passa um falso no construtor. Com `Config.get()` no meio do código, não dá.

### Uma classe que ninguém deve criar

```java
final class Prices {
    private Prices() {}      // nobody creates one

    static int withTax(int cents) { return cents + cents * 23 / 100; }
}
```

Sem o construtor privado, o Java cria um público sozinho, e `new Prices()` compila.

## Trade-offs

- **Um singleton é uma variável global**: qualquer parte do programa o muda, e um teste deixa sujeira para o próximo. Se ele só guarda dados que nunca mudam, o problema é bem menor.
- **Um por programa não é um no mundo**: com 3 cópias da aplicação rodando, há 3 objetos. Para algo único entre todas, use o banco de dados.
- **Ele é usado por todas as threads**: um `HashMap` comum dentro dele vai corromper dados. Veja [coleções concorrentes](concurrent-collections-and-compound-actions).

## Documentation Links

- [Enum — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Enum.html) — doc
- [Constructor.newInstance() — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/reflect/Constructor.html#newInstance(java.lang.Object...)) — doc
- [AccessibleObject.setAccessible() — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/reflect/AccessibleObject.html#setAccessible(boolean)) — doc
- [InaccessibleObjectException — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/reflect/InaccessibleObjectException.html) — doc
- [Serializable — Java SE API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/io/Serializable.html) — doc
- [Java Object Serialization Specification](https://docs.oracle.com/en/java/javase/25/docs/specs/serialization/index.html) — doc
