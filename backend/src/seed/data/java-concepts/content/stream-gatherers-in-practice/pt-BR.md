---
version: 1.0
updatedAt: 2026-12-23
title: "Stream Gatherers na prática"
summary: "100 chamadas de 100 ms caíram de 10,1 s para 1,1 s com mapConcurrent, e uma única chamada lenta levou o total a 3,9 s. Como escrever a sua própria operação intermediária, e quando um for é melhor."
---
## Objective

Escrever a operação intermediária que a Stream API não tem, e usar as prontas sabendo onde falham. O Collector personaliza o **fim** do stream; o Gatherer personaliza o **meio**. Definitivo desde o Java 24 (JEP 485).

## Use Cases

- Tirar repetidos por um campo, e não pelo objeto inteiro.
- Agrupar vizinhos: sessões de um usuário, sequências de dias seguidos.
- Chamar um serviço para cada elemento, com um limite de chamadas simultâneas.

## Deep Dive

### Os prontos

```java
Stream.of(1, 2, 3, 4, 5).gather(Gatherers.windowFixed(2));      // [1,2] [3,4] [5]
Stream.of(10, 20, 30, 40).gather(Gatherers.windowSliding(3));   // [10,20,30] [20,30,40]
Stream.of(1, 2, 3).gather(Gatherers.scan(() -> 0, Integer::sum)); // 1, 3, 6
```

Um detalhe do `windowSliding`: com menos elementos que a janela, ele entrega **uma janela incompleta**. `Stream.of(1, 2)` com janela de 3 dá `[[1, 2]]`. Uma média móvel que divide por 3 sem conferir o tamanho erra nesse caso.

### O seu, em três partes

```java
static <T, K> Gatherer<T, ?, T> distinctBy(Function<? super T, ? extends K> key) {
    return Gatherer.ofSequential(
        HashSet<K>::new,                                              // estado, um por execução
        Gatherer.Integrator.ofGreedy((seen, x, out) ->
            !seen.add(key.apply(x)) || out.push(x)));                 // repetido: não faz nada, continua
}

Stream.of("Ana", "ana", "Rui", "RUI", "Eva").gather(distinctBy(String::toLowerCase)).toList();
// [Ana, Rui, Eva]
```

O **integrador** recebe o estado, o elemento e a saída. O `push` manda um elemento adiante, quantas vezes você quiser, inclusive nenhuma. O booleano devolvido significa "posso receber mais".

A terceira parte é o **finalizador**, para o que sobrou no estado:

```java
static <T> Gatherer<T, ?, List<T>> chunkWhile(BiPredicate<T, T> same) {
    class State { List<T> current = new ArrayList<>(); }
    return Gatherer.ofSequential(
        State::new,
        Gatherer.Integrator.ofGreedy((st, x, out) -> {
            boolean more = true;
            if (!st.current.isEmpty() && !same.test(st.current.getLast(), x)) {
                more = out.push(List.copyOf(st.current));
                st.current = new ArrayList<>();
            }
            st.current.add(x);
            return more;
        }),
        (st, out) -> { if (!st.current.isEmpty()) out.push(List.copyOf(st.current)); });
}

Stream.of(1, 2, 3, 7, 8, 12).gather(chunkWhile((a, b) -> b == a + 1)).toList();
// [[1, 2, 3], [7, 8], [12]]
```

Sem o finalizador, o `[12]` some em silêncio. Teste sempre com o último grupo.

### Parando antes do fim

O `takeWhile` deixa de fora o elemento que o fez parar. Para incluí-lo:

```java
static <T> Gatherer<T, ?, T> takeUntil(Predicate<T> stop) {
    return Gatherer.ofSequential((_, x, out) -> out.push(x) && !stop.test(x));
}

Stream.of("a", "b", "END", "c").gather(takeUntil("END"::equals)).toList();
// [a, b, END]
```

Devolva o que o `push` devolveu. Quando é `false`, ninguém adiante quer mais nada.

O `ofGreedy` declara que esse integrador nunca para **por decisão própria**, e deixa o stream pular verificações. O `takeUntil` decide parar, então não o usa.

### `mapConcurrent`: chamadas com limite

100 chamadas de 100 ms cada:

| | Tempo |
|---|---|
| `map` | 10,10 s |
| `mapConcurrent(10, ...)` | **1,08 s** |
| `mapConcurrent(50, ...)` | 0,24 s |
| `parallelStream().map` (14 processadores) | 0,81 s |

```java
List<Price> prices = ids.stream()
    .gather(Gatherers.mapConcurrent(10, id -> client.price(id)))
    .toList();
```

Ele usa virtual threads e **mantém a ordem**. Você escolhe o limite pelo que o outro lado aguenta. O `parallelStream` dá um número que depende da máquina, e ocupa o pool comum, que a aplicação inteira divide.

Três comportamentos para conhecer:

- **Uma chamada lenta segura as outras.** Como a ordem é mantida, os resultados esperam o da frente, e a janela não avança. Com a primeira chamada levando 3 s e as outras 99 levando 100 ms, o total foi de 1,1 para **3,9 s**.
- **Um erro cancela as outras.** Com uma falha na chamada 5, 13 tinham começado e 3 foram interrompidas. A exceção chega sem ser embrulhada em outra. As que já terminaram não são desfeitas.
- **Ele começa mais do que você usa.** Com `findFirst()`, 10 chamadas começaram para usar uma. Se a chamada custa dinheiro ou altera algo, isso importa.

### Não serve para trabalho de CPU

200.000 cálculos curtos, de uns 8 µs cada:

| | Tempo |
|---|---|
| sequencial | 1.615 ms |
| `parallelStream` | **179 ms** |
| `mapConcurrent(8, ...)` | 1.501 ms |

Criar uma virtual thread para cada cálculo curto consome o ganho. Esperar a rede: `mapConcurrent`. Calcular: `parallelStream`.

### Em um stream paralelo

Um gatherer feito com `ofSequential` funciona corretamente dentro de um stream paralelo: aquela etapa roda em ordem, e as outras continuam paralelas. O mesmo cálculo seguido de `windowFixed(100)` levou 162 ms.

O que quebra é o estado **fora** do gatherer:

```java
var seen = new HashSet<Integer>();                          // compartilhado: errado
Gatherer.of((_, x, out) -> !seen.add(x) || out.push(x));
```

Em 200 execuções paralelas que deveriam contar 1.000 elementos, ele contou de 1.000 a **2.133**, e nunca lançou uma exceção. O estado vai no inicializador.

O `Gatherer.of` com inicializador também aceita um **combinador**, para juntar o estado de duas partes. Só escreva um se tiver medido que precisa.

### O custo

5 milhões de elementos, já aquecido:

| | Tempo |
|---|---|
| `map(i -> i + 1)` | 29 a 33 ms |
| a mesma coisa como gatherer | 36 a 59 ms |
| `windowFixed(1000)` | 16 a 25 ms |
| um `for` com `subList` | 8 a 9 ms |

São poucos nanossegundos por elemento. Não importa quando há algum trabalho de verdade, mas não reescreva `map` e `filter` como gatherers.

## Trade-offs

- **Um `for` costuma ser mais claro** para uma lógica com estado usada uma única vez. O gatherer vale a pena quando ganha um nome e é reutilizado: `chunkWhile` se lê melhor que dez linhas no meio de um método.
- **Para uma lista que já está na memória**, dividir em lotes com `subList` é mais simples e copia menos.
- **`mapConcurrent` ou concorrência estruturada?** O primeiro é para a mesma chamada sobre muitos itens. Para chamadas diferentes (usuário + pedidos), use `structured-concurrency`.
- **Não há timeout nem nova tentativa** no `mapConcurrent`. Coloque-os dentro da função, no cliente HTTP.
- **O depurador ajuda pouco** no meio de um stream. Teste o gatherer sozinho: vazio, um elemento, e o último grupo incompleto.

## Documentation Links

- [JEP 485: Stream Gatherers](https://openjdk.org/jeps/485) - doc
- [Java SE 25: Stream Gatherers](https://docs.oracle.com/en/java/javase/25/core/stream-gatherers.html) - doc
- [Gatherers, Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Gatherers.html) - doc
