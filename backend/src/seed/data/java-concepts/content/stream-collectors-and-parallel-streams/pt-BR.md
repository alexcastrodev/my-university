---
version: 1.2
updatedAt: 2026-12-24
title: Collectors de Stream e Streams Paralelas
summary: "Juntar 100 mil números em paralelo com forEach deu errado em 15 de 20 tentativas, uma delas com menos da metade dos dados. Como agrupar e somar com collectors, e quando o paralelo vale a pena."
---
## Objective

Esta lição tem duas partes: os **collectors**, que juntam o resultado de uma [stream](stream-api-fundamentals), e as **streams paralelas**, que dividem o trabalho entre os núcleos.

As duas se encontram em um erro comum. Coloquei 100 mil números em uma lista, em paralelo, usando `forEach` e `add`. Em 20 tentativas:

| Resultado | Vezes |
|---|---|
| Certo | 5 |
| Faltando números (uma ficou só com 43.907) | **10** |
| Exceção | **5** |

Com um collector, dá sempre certo.

## Use Cases

- Total por cidade, pedidos por cliente, média por mês.
- Transformar uma lista em um `Map`.
- Usar todos os núcleos em um cálculo demorado.

## Deep Dive

Rodei tudo com Java 25, em 4 núcleos. Os exemplos usam `import static java.util.stream.Collectors.*` e estes pedidos:

```java
record Order(String city, String customer, int cents, boolean paid) {}

var orders = List.of(
        new Order("Lisboa", "Ana", 5000, true),
        new Order("Porto", "Bia", 3000, true),
        new Order("Lisboa", "Caio", 2000, false),
        new Order("Braga", "Ana", 1000, true));
```

### Agrupando

```java
orders.stream().collect(groupingBy(Order::city, summingInt(Order::cents)));
// {Lisboa=7000, Porto=3000, Braga=1000}

orders.stream().collect(groupingBy(Order::city, mapping(Order::customer, toList())));
// {Lisboa=[Ana, Caio], Porto=[Bia], Braga=[Ana]}
```

O primeiro argumento diz **pelo que** agrupar. O segundo, **o que fazer** com cada grupo. A ordem das chaves não é garantida. Se precisar dela, use `groupingBy(Order::city, TreeMap::new, ...)`.

### Dois grupos: sim ou não

```java
orders.stream().collect(partitioningBy(Order::paid, counting()));
// {false=1, true=3}
```

Com `partitioningBy`, as duas chaves sempre existem, mesmo quando um dos grupos está vazio. Com `groupingBy`, um grupo sem elementos não aparece, e o `get` devolve `null`.

### O `toMap` não aceita chave repetida

```java
orders.stream().collect(toMap(Order::city, Order::cents));
// IllegalStateException: Duplicate key Lisboa (attempted merging values 5000 and 2000)

orders.stream().collect(toMap(Order::city, Order::cents, Integer::sum));
// {Lisboa=7000, Porto=3000, Braga=1000}
```

É bom que ele reclame: sem isso, um dos pedidos sumiria. Diga o que fazer com os dois valores no terceiro argumento.

### Vários números em uma passada

```java
orders.stream().mapToInt(Order::cents).summaryStatistics();
// {count=4, sum=11000, min=1000, average=2750.000000, max=5000}
```

### Paralelo: quando vale a pena

O `.parallel()` divide os dados em pedaços, um para cada núcleo, e junta os resultados. Dividir e juntar também custam:

| Trabalho | Normal | Paralelo |
|---|---|---|
| Achar primos até 3 milhões | 228 ms | **60 ms** |
| Somar mil números | **0,003 ms** | 0,027 ms |
| Somar uma `LinkedList` de 5 milhões | 15,7 ms | 14,6 ms |

- Com muito cálculo, 4 núcleos renderam quase 4 vezes.
- Com pouco trabalho, ficou **8 vezes mais lento**.
- Uma `LinkedList` é difícil de dividir: para achar o meio, é preciso andar até ele. Prefira `ArrayList` e arrays.

### Nunca mude algo de fora

É o erro do começo:

```java
var result = new ArrayList<Integer>();
IntStream.range(0, 100_000).parallel()
        .forEach(result::add);               // wrong

List<Integer> right = IntStream.range(0, 100_000).parallel()
        .boxed()
        .toList();
```

Várias threads mudam o mesmo `ArrayList`, que não foi feito para isso. Cada passo deve só usar o que recebe e devolver algo.

### O `reduce` precisa de um valor neutro

```java
IntStream.rangeClosed(1, 8).reduce(10, Integer::sum);              // 46
IntStream.rangeClosed(1, 8).parallel().reduce(10, Integer::sum);   // 116
```

O 10 foi somado uma vez para cada pedaço. O primeiro valor não pode mudar nada: 0 para somar, 1 para multiplicar. A operação também precisa dar o mesmo resultado em qualquer agrupamento: a subtração não dá.

### Não use para esperar

Todas as streams paralelas do programa dividem as mesmas threads, cerca de uma por núcleo. 40 tarefas que só esperam 50 ms:

| | Tempo |
|---|---|
| Stream paralela | 512 ms |
| [Threads virtuais](thread-model-legacy-vs-virtual-threads) | **51 ms** |

E, enquanto ela espera, as outras streams paralelas também esperam.

## Trade-offs

- **Em um servidor, pense duas vezes**: os núcleos já estão ocupados com outras requisições. O paralelo deixa uma mais rápida e as outras mais lentas.
- **Collector ou SQL**: se os dados estão no banco, um `GROUP BY` lá evita trazer tudo para a memória.
- **O `forEach` em paralelo não tem ordem**: o `forEachOrdered` a mantém, mas perde parte do ganho.
- **Três `groupingBy` um dentro do outro**: funciona, mas ninguém lê. Crie um `record` para a chave.

## Documentation Links

- [Collectors — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Collectors.html) — doc
- [Collector — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Collector.html) — doc
- [Stream — Java SE 25 API (see the "Parallelism" section)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Stream.html) — doc
- [java.util.stream package summary — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/package-summary.html) — doc
- [Collector.Characteristics — what are the characteristics of a Collector?](https://youtube.com/shorts/zsSblXfes88) — video
