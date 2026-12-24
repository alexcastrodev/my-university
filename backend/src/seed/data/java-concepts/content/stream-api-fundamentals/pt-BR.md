---
version: 1.2
updatedAt: 2026-12-24
title: Fundamentos da Stream API
summary: "Uma stream sobre 1 milhão de números olhou só 7 deles. Cada elemento percorre o caminho inteiro antes de o próximo começar, e nada roda sem um passo final. Como ler, escrever e escolher uma stream."
---
## Objective

Uma **stream** é um jeito de dizer o que você quer de uma lista de dados, passo a passo, sem escrever o laço. Esta procura o primeiro múltiplo de 7, entre 1 milhão de números, e calcula o quadrado dele:

```java
int firstSquare = IntStream.rangeClosed(1, 1_000_000)
        .filter(n -> n % 7 == 0)
        .map(n -> n * n)
        .findFirst()
        .getAsInt();      // 49
```

Contei quantas vezes cada passo rodou:

| Passo | O que muitos esperam | O que aconteceu |
|---|---|---|
| `filter` | 1.000.000 | **7** |
| `map` | 142.857 | **1** |

A stream só faz o necessário. Esta lição mostra como ela funciona, e os erros de quem não sabe disso.

## Use Cases

- Filtrar, transformar e juntar dados de uma lista.
- Procurar o primeiro que serve.
- Somar, contar, achar o maior.

## Deep Dive

Rodei tudo com Java 25.

### As três partes

```java
List<String> names = orders.stream()        // 1. where the data comes from
        .filter(Order::paid)                // 2. steps
        .map(Order::customer)
        .distinct()
        .sorted()
        .toList();                          // 3. the result
```

Lê-se como uma frase: "dos pedidos, pegue os pagos, veja o cliente, sem repetir, em ordem, como lista".

### Um elemento por vez

Parece que o `filter` passa por tudo, e depois o `map` passa por tudo. Não é assim:

```java
Stream.of("Ana", "Bia", "Caio")
        .filter(n -> n.length() == 3)
        .map(String::toUpperCase)
        .forEach(System.out::println);
```

A ordem em que aconteceu:

| Elemento | Passos |
|---|---|
| Ana | `filter`, `map`, `forEach` |
| Bia | `filter`, `map`, `forEach` |
| Caio | `filter`: para aqui |

É por isso que o `findFirst` consegue parar cedo:

```viz
type: moves
mark 0 | Não é múltiplo de 7: descartado.
mark 1 | Não é múltiplo de 7: descartado.
mark 2 | Não é múltiplo de 7: descartado.
mark 3 | Não é múltiplo de 7: descartado.
mark 4 | Não é múltiplo de 7: descartado.
mark 5 | Não é múltiplo de 7: descartado.
mark 6 | O 7 passa. Ele vira 49, e tudo para aqui.
---
1
2
3
4
5
6
7
8
9
```

### Alguns passos precisam de tudo

O `sorted` não tem como dar o primeiro sem ver o último. Com mil números, `sorted().limit(3)` leu os mil. Então coloque o `filter` **antes** do `sorted`: haverá menos para ordenar.

### Sem um passo final, nada roda

```java
orders.stream().filter(o -> { log(o); return true; });   // does nothing
```

O `filter` e o `map` só preparam. Quem faz rodar é o último passo: `toList`, `forEach`, `count`, `sum`, `findFirst`.

Mesmo com um passo final, o Java pode pular alguns. Coloquei um `peek` que conta em uma lista de 3, e terminei com `count()`. A resposta foi 3, e o `peek` rodou **zero** vezes: o Java já sabia o tamanho. Nunca coloque algo importante em um `peek`.

### Ela só serve uma vez

```java
var stream = Stream.of(1, 2);
stream.count();
stream.count();   // IllegalStateException
```

A mensagem é `stream has already been operated upon or closed`. Guarde a lista, e chame `stream()` de novo.

### Números: use `mapToInt`

```java
int total = orders.stream()
        .mapToInt(Order::cents)
        .sum();
```

Além de ter `sum`, `average` e `max`, ele evita criar um objeto para cada número. Somando 5 milhões de números de uma `List<Integer>`:

| | Tempo |
|---|---|
| `reduce(0, Integer::sum)` | 24,3 ms |
| `mapToInt(x -> x).sum()` | **2,9 ms** |

## Trade-offs

- **Stream ou `for`**: os dois são bons. Use um `for` quando precisar mudar variáveis de fora, sair no meio, ou tratar uma exceção verificada.
- **O `toList()` não pode ser mudado**: `add` lança `UnsupportedOperationException`. Se precisar mudar, use `collect(Collectors.toCollection(ArrayList::new))`.
- **Dez passos seguidos são difíceis de ler**: dê nome a uma parte deles, em um método.
- **Para agrupar, juntar e usar vários núcleos**: veja [collectors e streams paralelas](stream-collectors-and-parallel-streams). Para criar os seus próprios passos, veja [gatherers](stream-gatherers-in-practice).

## Lab

Neste lab você recebe `SalesReport`, com os métodos de relatório vazios, e o record `Sale` pronto. Seu trabalho é implementar cada relatório como um pipeline de stream. A ideia central é ganhar conforto com filter/map/reduce/collect, de modo que resumir uma coleção deixe de ser um `for` com variáveis acumuladoras e passe a ser uma descrição declarativa do resultado desejado.

**O cenário**

Perguntas sobre uma lista de vendas.

- `Sale(product, amount)`: um produto e um valor.
- `totalAmount(sales)`: soma de todos os valores.
- `productNamesSorted(sales)`: nomes de produto distintos, em ordem alfabética.
- `topSaleByAmount(sales)`: a venda de maior valor.
- `totalsByProduct(sales)`: total por produto, em um `Map<String, Double>`.
- `averageAmount(sales)`: média dos valores (opcional).

Todos os métodos recebem uma `List<Sale>` e devem ser escritos como pipeline, não como loop.

**O que você vai fazer, passo a passo**

1. **Somar (TODO-00).** Use `mapToDouble` seguido de `sum()`. Numa lista vazia o total é zero, e há um teste para isso.
2. **Nomes distintos e ordenados (TODO-01).** Extraia o produto de cada venda com `map`, elimine repetidos com `distinct()`, ordene com `sorted()` e colete em uma lista.
3. **Maior venda (TODO-02).** Use `max` com `Comparator.comparingDouble(Sale::amount)`. O `max` devolve um `Optional`: transforme o caso vazio em `NoSuchElementException("no sales")`.
4. **Agrupar e somar (TODO-03).** Use `Collectors.groupingBy` com `Collectors.summingDouble` para obter o total por produto.

**Como saber que terminou**

`mvn test` fica todo verde. Você deve conseguir apontar, em cada método, qual passo é intermediário (`map`, `distinct`, `sorted`) e qual é terminal, e explicar por que nada executa até o terminal ser chamado.

**Desafios opcionais**

- **TODO-04:** implemente `averageAmount()`, devolvendo a média dos valores, ou `0.0` se a lista estiver vazia. Compare como você expressa "sem vendas" aqui (um resultado vazio) com o que `topSaleByAmount()` faz para a mesma entrada (uma exceção).

**Pré-requisitos:** sintaxe básica de Java, lambdas e method references. O projeto usa Java 21 e Maven.

**Como rodar:** clone o repositório, entre em `java-concepts/stream-api-fundamentals` e rode `mvn test` (da raiz: `mvn -pl java-concepts/stream-api-fundamentals test`). Os métodos começam lançando `UnsupportedOperationException("Not implemented yet.")` e os comentários `TODO-NN` trazem dicas, então os testes vermelhos são o seu checklist.

## Documentation Links

- [java.util.stream — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/package-summary.html) — doc
- [Stream — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Stream.html) — doc
- [Collector — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Collector.html) — doc
- [Collectors — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Collectors.html) — doc
- [Gatherer — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Gatherer.html) — doc
- [Gatherers — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Gatherers.html) — doc
- [JEP 485: Stream Gatherers](https://openjdk.org/jeps/485) — doc
