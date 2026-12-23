---
version: 1.1
updatedAt: 2026-12-23
title: "Collections API e Streams: Sizing, Sincronização e Laziness"
summary: "Por que coleções não são sincronizadas por padrão, por que dimensionar uma coleção antecipadamente importa, e por que uma cadeia de operações de Stream processa muito menos dados do que parece."
---
## Objective

Entender três defaults relevantes para performance nas APIs de Collections e Streams do Java: por que coleções não são sincronizadas por padrão, por que dimensionar uma coleção antecipadamente importa, e por que uma cadeia de operações de `Stream` processa muito menos dados do que parece.

## Use Cases

- Decidir entre `Collections.synchronizedList()` e um `ArrayList` simples para uma coleção que hoje é single-threaded mas pode não continuar assim.
- Explicar por que construir um `HashMap` ou `ArrayList` com uma capacidade inicial precisa reduz de forma mensurável a pressão sobre o garbage collector num hot path.
- Entender por que encadear várias chamadas `Stream.filter()` seguidas de `findFirst()` pode ser dramaticamente mais barato do que parece, em vez de assumir que cada filter varre a coleção inteira.

## Deep Dive

### Não sincronizado por padrão, de propósito

Quase toda classe de coleção Java não é sincronizada por padrão — `Hashtable`, `Vector` e seus parentes são as exceções históricas, datando de antes de o Collections Framework existir, quando o Java tentava tornar thread safety o padrão. Essa abordagem acabou custando performance real mesmo quando nada estava de fato disputando o lock, então toda classe de coleção adicionada desde então foi na direção contrária: rápida e não sincronizada, com `Collections.synchronizedList()` e afins disponíveis para quando você realmente precisa da segurança. Medida em single-thread, a diferença entre uma chamada de método não sincronizada, uma `synchronized` e uma baseada em CAS é de alguns nanossegundos — real, mas geralmente insignificante perto de tudo o mais que uma requisição típica faz. A decisão de fato não é realmente sobre essa diferença: é se a coleção pode algum dia ser tocada por mais de uma thread, agora ou depois.

### Sizing importa porque coleções são apoiadas em arrays

Um `ArrayList`, por baixo dos panos, é um `Object[]`. Um `HashMap` é um array de entries indexado por hash. Quando um construtor aceita um tamanho inicial, a coleção é apoiada em um array, e acertar o tamanho aproximado evita trabalho.

Um `ArrayList` sem tamanho começa vazio, vai para 10 no primeiro `add`, e cresce cerca de 50% cada vez que enche (10, 15, 22, 33, 49). Cada crescimento aloca um array novo e copia tudo. O `StringBuilder` e o `ByteArrayOutputStream` mais ou menos dobram, e pagam o mesmo tipo de custo.

### O número em `new HashMap<>(100)` não é o que parece

No `ArrayList`, o número é quantos elementos cabem. No `HashMap`, é o **tamanho da tabela**, que cresce quando está 75% cheia. Pedi 100 e pus 100:

- `new HashMap<>(100)`: uma tabela de 128, que cresceu para 256 no caminho. O resize que você queria evitar aconteceu.
- `HashMap.newHashMap(100)`, desde o Java 19: uma tabela de 256 desde o começo.

| 1 milhão de elementos | Sem tamanho | `new HashMap<>(n)` / `new ArrayList<>(n)` | `HashMap.newHashMap(n)` |
|---|---|---|---|
| `ArrayList` | 8 ms | **3,6 ms** | |
| `HashMap` | 14 ms | 12 ms | **10 ms** |

O ganho é real, e pequeno em termos absolutos: 4 ms em um milhão de elementos. Faça quando já souber o tamanho, e não saia mudando código por isso.

### Streams são lazy — uma cadeia de filter faz menos trabalho do que parece

```java
Stream<String> stream = symbols.stream();
Optional<String> t = stream
    .filter(s -> s.charAt(0) != 'A')
    .filter(s -> s.charAt(1) != 'A')
    .filter(s -> s.charAt(2) != 'A')
    .filter(s -> s.charAt(3) != 'A')
    .findFirst();
```

Cada chamada `filter()` não varre nada: ela só acrescenta um passo ao pipeline. Nenhuma comparação acontece até o `findFirst()` pedir um valor, e aí os elementos passam **um de cada vez**, só até onde for preciso. Se o primeiro filtro recusa um, ele pega o próximo, e nada desce.

O outro jeito seria montar uma lista nova depois de cada filtro. Contei quantos elementos cada filtro examinou, sobre as 456.976 combinações de quatro letras, em ordem, até achar `BBBB`:

| Filtro | Com o stream | Com uma lista a cada passo |
|---|---|---|
| 1º | 18.280 | 456.976 |
| 2º | 704 | 439.400 |
| 3º | 28 | 422.500 |
| 4º | 2 | 406.250 |

## Trade-offs

- **O `synchronizedList` não resolve tudo.** Ele protege cada chamada, e não uma sequência delas. Quatro threads fazendo "se não contém, adiciona" com 500 valores diferentes terminaram com 534 elementos na lista. Se várias threads vão usar, escolha uma coleção concorrente e as operações atômicas dela, como `ConcurrentHashMap.newKeySet().add(x)`. Veja `concurrent-collections-and-compound-actions`.
- **Subdimensionar uma coleção custa memória e tempo de cópia; superdimensionar desperdiça memória à toa** — o ganho de um sizing preciso só existe se a estimativa for de fato próxima; uma capacidade inicial exageradamente grande troca o custo de resize por heap permanentemente desperdiçado.
- **Laziness é um ganho para operações de short-circuit (`findFirst`, `anyMatch`, `limit`) e um não-problema para as que precisam ver tudo de qualquer forma (`collect`, `count` sem `limit`, `forEach`)** — não espere que um pipeline lazy magicamente economize trabalho numa operação que sempre ia processar o stream inteiro independentemente de como os passos intermediários foram escritos.

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 12 "Java SE API Tips", "Java Collections API" and "Stream and Filter Performance", pp. 392-401 — book
- [Collections — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Collections.html) — doc
- [Stream — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Stream.html) — doc
