---
version: 1.1
updatedAt: 2026-12-24
summary: "Um map que esquece sozinho: quando mais ninguém usa a chave, a entrada some. Mas, com 50 valores que apontavam para as próprias chaves, os 50 ficaram para sempre. E por que ele não é um cache."
title: A Classe WeakHashMap
---
## Objective

Você quer prender uma informação a um objeto que não é seu. Com um `HashMap`, há um problema: o map segura o objeto, e ele nunca sai da memória, mesmo quando mais ninguém o usa.

O `WeakHashMap` segura a chave de forma **fraca**. Quando só o map conhece a chave, o coletor de lixo pode levá-la, e a entrada some:

```java
var notes = new WeakHashMap<User, String>();
var ana = new User("Ana");
notes.put(ana, "gosta de café");
notes.put(new User("Bruno"), "gosta de chá");   // ninguém mais guarda o Bruno

// depois que o coletor de lixo roda, só resta a Ana
```

Testei com 3 entradas no Java 25: duas chaves sem nenhum outro dono. Depois do coletor de lixo, sobrou 1.

Esta lição mostra duas formas de isso dar errado, e o que usar para um cache.

## Use Cases

- Dados extras sobre objetos criados por uma biblioteca.
- Informação por classe ou por `ClassLoader`, sem impedir que sejam descarregados.

## Deep Dive

### Erro 1: o valor segura a chave

```java
class Photo {
    final User owner;                  // aponta para a chave
    Photo(User owner) { this.owner = owner; }
}
var photos = new WeakHashMap<User, Photo>();     // nada nunca sai
```

O map segura o valor de forma **forte**. O valor segura a chave. Então sempre há alguém que usa a chave, e a entrada nunca sai. Pus 50 entradas assim, sem nenhum outro dono: **as 50 ficaram**.

A solução é tornar o valor fraco também:

```java
var photos = new WeakHashMap<User, WeakReference<Photo>>();
```

Com isso, nenhuma ficou. Mas repare: agora o valor também pode sumir a qualquer momento. Isso só serve se você sabe viver sem ele.

### Erro 2: chaves que nunca somem

Pus 5 entradas, com chaves que não guardei em nenhuma variável. Estas são as que ficaram:

| Chave | Ficou? |
|---|---|
| `"literal"` | **sim** |
| `new String("copy")` | não |
| `String.valueOf(1000)` | não |
| o número `100` | **sim** |
| o número `100_000` | não |

Textos escritos no código e números pequenos são guardados pelo próprio Java, para compartilhar. Com eles, a entrada nunca sai. Com os outros, ela some quase na hora. Para texto e números, nunca faz sentido.

Use como chave um objeto com identidade própria, cuja vida você quer acompanhar.

### Quando ela some?

Ninguém sabe. Depende de quando o coletor de lixo roda. A entrada é retirada na próxima operação no map, como `get` ou `size`.

Por isso o `size()` pode diminuir sozinho, e `containsKey` seguido de `get` pode dar `null`. Faça sempre um único `get`, e confira o `null`.

### Ele não é um cache

Um bom cache guarda o que é **muito usado**. Este guarda o que **alguém segura**. São coisas diferentes: ele pode jogar fora o item mais usado, e não tem tamanho máximo.

Para um cache, use o Caffeine, com tamanho máximo e tempo de validade. Veja [referências fracas, suaves e fantasmas](weak-soft-and-phantom-references) para os outros tipos.

## Trade-offs

- **Ele usa `equals`, e não identidade**: duas chaves iguais são a mesma entrada. Quando a primeira chave some, a entrada vai junto, embora a segunda ainda exista.
- **Não é para várias threads**: use `Collections.synchronizedMap(new WeakHashMap<>())`.
- **Se você controla a classe**, um campo nela é mais simples que qualquer map.
- **Para informação por thread ou por requisição**, veja `ScopedValue`.

## Documentation Links

- *Java: The Complete Reference*, 12th Edition (Herbert Schildt) — Chapter 20, p. 612 — book
- [WeakHashMap — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/WeakHashMap.html) — doc
- [WeakReference — java.lang.ref](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/ref/WeakReference.html) — doc
- [Map — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Map.html) — doc
