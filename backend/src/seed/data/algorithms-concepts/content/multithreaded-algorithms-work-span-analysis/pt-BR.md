---
version: 1.1
updatedAt: 2026-12-24
title: "Paralelismo Fork-Join: Work, Span e os Limites do Speedup"
description: "Com 4 processadores, uma conta foi de 113 para 27 ms. Dividindo demais o trabalho, subiu para 185. E somar números em paralelo foi mais lento que em fila. Como saber antes se vale a pena dividir."
---
## Objetivo

Você tem 4 processadores. O programa fica 4 vezes mais rápido? Depende de como você divide. Fiz uma conta para cada um de 20 milhões de números, no Java 25:

| Como | Tempo |
|---|---|
| Uma thread | 113 ms |
| 4 threads, pedaços de 100 mil | **27 ms** |
| 4 threads, pedaços de 10 | 39 ms |
| 4 threads, pedaços de 1 | **185 ms** |

Dividir até o fim foi **mais lento** que não dividir. Esta lição mostra dois números que dizem, antes, quanto dá para ganhar: o **trabalho** (work) e o **caminho mais longo** (span).

## Casos de Uso

- Decidir se vale a pena usar `parallelStream`.
- Entender por que mais máquinas não deixaram mais rápido.
- Dividir uma conta grande com `ForkJoinPool`.

## Aprofundamento

### Work e span

- **Work**: o total de tudo o que precisa ser feito. É o tempo com um processador.
- **Span**: a maior corrente de coisas que precisam esperar umas pelas outras. É o tempo com **infinitos** processadores.

Para fazer um jantar: o work é a soma de todas as receitas. O span é o prato mais demorado, do começo ao fim. Com 50 cozinheiros, o bolo ainda precisa de 40 minutos no forno.

```mermaid
graph TD
  A["dividir"] --> B["metade esquerda"]
  A --> C["metade direita"]
  B --> D["somar as duas"]
  C --> D
```

### Quanto dá para ganhar

Com `P` processadores, o tempo nunca é menor que:

- `work / P`: mesmo dividindo perfeitamente;
- `span`: mesmo com infinitos processadores.

`work / span` é o **paralelismo**: a partir desse número de processadores, comprar mais não adianta.

Um exemplo: se 10% do programa precisa ser feito em fila, o ganho máximo é de **10 vezes**, com mil processadores. É a lei de Amdahl. Por isso vale a pena olhar primeiro a parte que não se divide.

### Dividir e juntar

```java
class SumTask extends RecursiveTask<Long> {
    private final int[] data;
    private final int from, to, limit;

    SumTask(int[] data, int from, int to, int limit) {
        this.data = data; this.from = from; this.to = to; this.limit = limit;
    }

    @Override protected Long compute() {
        if (to - from <= limit) {                  // small: do it here
            long sum = 0;
            for (int i = from; i < to; i++) sum += work(data[i]);
            return sum;
        }
        int middle = (from + to) >>> 1;
        var left = new SumTask(data, from, middle, limit);
        left.fork();                               // someone else can do the left half
        long right = new SumTask(data, middle, to, limit).compute();
        return right + left.join();
    }

    static long work(int x) {                      // some calculation for each item
        long h = x;
        for (int i = 0; i < 20; i++) h = h * 31 + (h >>> 7);
        return h;
    }
}
```

O `fork` deixa a metade esquerda disponível para outra thread. Esta segue com a metade direita, e depois espera a outra com `join`. Se ninguém pegou a esquerda, ela mesma faz.

Uma thread parada **rouba** pedaços das outras. Então a divisão não precisa ser perfeita.

Um erro comum: chamar `fork` nas duas metades, e depois `join`. Funciona, mas esta thread entrega o trabalho e fica parada.

### O tamanho dos pedaços

Criar uma tarefa tem um custo. Se o pedaço é um único número, criá-la custa mais que a conta. Entre 100 e 5 milhões, o tempo foi o mesmo, de 26 a 28 ms.

Então não é preciso o tamanho perfeito. Ele só não pode ser **pequeno demais**, nem tão grande que não haja pedaços para todos: com um pedaço só, voltou a 108 ms.

### Quando o paralelo perde

| Tarefa | Em fila | Em paralelo (4) |
|---|---|---|
| Somar 1.000 números | **0,0018 ms** | 0,0175 ms |
| Somar 20 milhões de números | **5,4 ms** | 7,7 ms |
| Ordenar 20 milhões de números | 1.249 ms | **423 ms** |

Somar é tão simples que uma única thread já usa quase toda a velocidade da memória. Mais processadores pedem dados ao mesmo lugar, e esperam. Ordenar tem muito mais conta para cada número, e ganha.

## Trade-offs

- **Meça antes**: `parallelStream` é só uma palavra, e pode piorar sem nenhum aviso.
- **Não espere a rede dentro dele**: o `parallelStream` usa um pool dividido por todo o programa. Uma consulta lenta ali bloqueia os outros. Para rede e disco, use virtual threads.
- **Não mude dados compartilhados**: cada pedaço precisa calcular o seu, e juntar no fim.
- **A ordem da soma muda com `double`**: o resultado pode ser diferente nos últimos dígitos.
- **Em um servidor**: se já há 100 requisições ao mesmo tempo, os processadores estão ocupados. Paralelizar cada uma não ganha nada.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 26 "Parallel Algorithms", Seção 26.1 "The basics of fork-join parallelism", pp. 748-770 — [mitpress.mit.edu/9780262046305](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
