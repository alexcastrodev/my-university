---
version: 1.1
updatedAt: 2026-12-24
title: "Branch and Bound: Podando a Árvore de Busca para Otimização Inteira e Combinatória"
description: "Escolher entre 100 itens tem mais combinações que um número de 30 dígitos, e 449 passos acharam a melhor. Em um caso ruim com 30 itens, foram 607 milhões. Como descartar o que não pode ganhar."
---
## Objetivo

Você quer a **melhor** combinação, e há combinações demais para testar. A ideia do branch and bound: antes de explorar um caminho, calcule **o máximo** que ele poderia dar. Se isso não ganha do que você já tem, descarte o caminho inteiro.

Com a [mochila](knapsack-01-vs-fractional), e itens aleatórios, no Java 25:

| Itens | Combinações | Passos |
|---|---|---|
| 25 | 33 milhões | 97 |
| 40 | 1,1 trilhão | 109 |
| 100 | 1,3 × 10³⁰ | **449** |

Levou menos de 0,1 ms, e a resposta é exatamente a melhor, confirmada por outro algoritmo.

Mas não é mágica. Em um caso montado para ser ruim, com só 30 itens, foram **607 milhões** de passos. Esta lição mostra como funciona, e o que faz a diferença.

## Casos de Uso

- Escolher projetos, cargas ou investimentos com um limite.
- Rotas de entrega e agendas de produção.
- É a base dos solvers de programação inteira.

## Aprofundamento

### Um limite fácil de calcular

Como saber o máximo que um caminho pode dar, sem explorá-lo? Resolva uma versão **mais fácil** do problema.

Na mochila, finja que os itens podem ser cortados. A regra [gulosa](greedy-algorithms-activity-selection) resolve isso na hora. A resposta real, sem cortar, nunca é melhor que essa.

### Veja acontecer

Capacidade 50. A pesa 10 e vale 60. B pesa 20 e vale 100. C pesa 30 e vale 120. `+A` quer dizer levar A, e `-A`, deixar.

```viz
type: tree
insert n0 início | Valor 0. Daqui, no máximo 240.
insert n1 +A parent=n0 side=left | Valor 60. Daqui, no máximo 240.
recolor n1 best | O melhor até agora: 60.
insert n2 +B parent=n1 side=left | Valor 160. Daqui, no máximo 240.
recolor n1 open | Já não é o melhor.
recolor n2 best | O melhor até agora: 160.
insert n3 -C parent=n2 side=right | Valor 160. Daqui, no máximo 160.
insert n4 -B parent=n1 side=right | Valor 60. Daqui, no máximo 180.
insert n5 +C parent=n4 side=left | Valor 180. Daqui, no máximo 180.
recolor n2 open | Já não é o melhor.
recolor n5 best | O melhor até agora: 180.
insert n6 -C parent=n4 side=right | Valor 60. Daqui, no máximo 60.
insert n7 -A parent=n0 side=right | Valor 0. Daqui, no máximo 220.
insert n8 +B parent=n7 side=left | Valor 100. Daqui, no máximo 220.
insert n9 +C parent=n8 side=left | Valor 220. Daqui, no máximo 220.
recolor n5 open | Já não é o melhor.
recolor n9 best | O melhor até agora: 220.
insert n10 -C parent=n8 side=right | Valor 100. Daqui, no máximo 100.
insert n11 -B parent=n7 side=right | Valor 0. Daqui, no máximo 120.
recolor n11 pruned | No máximo 120, e já temos 220: corte.
```

### O código

```java
record Item(int weight, int value) {}

static long best(List<Item> items, int capacity) {
    var sorted = items.stream()
            .sorted(Comparator.comparingDouble((Item i) -> -(double) i.value() / i.weight())).toList();
    return search(sorted, 0, capacity, 0, 0);
}

static long search(List<Item> items, int i, int room, long value, long best) {
    best = Math.max(best, value);
    if (i == items.size() || value + limit(items, i, room) <= best) return best;    // cannot win
    Item item = items.get(i);
    if (item.weight() <= room)
        best = search(items, i + 1, room - item.weight(), value + item.value(), best);
    return search(items, i + 1, room, value, best);
}

static double limit(List<Item> items, int i, int room) {    // as if items could be cut
    double sum = 0;
    for (; i < items.size() && items.get(i).weight() <= room; i++) {
        room -= items.get(i).weight();
        sum += items.get(i).value();
    }
    return i == items.size() ? sum : sum + (double) items.get(i).value() * room / items.get(i).weight();
}
```

Dois detalhes fazem quase todo o trabalho:

- **Os itens que valem mais por quilo vêm primeiro**: assim, uma boa resposta aparece cedo, e corta mais.
- **Ele tenta levar antes de deixar**: pelo mesmo motivo.

### O caso ruim

Fiz itens cujo valor é igual ao peso, todos pares, com uma capacidade ímpar. O limite sempre diz "dá para encher tudo", e isso nunca é verdade. Então ele nunca corta:

| Itens | Passos | Tempo |
|---|---|---|
| 25 | 14,8 milhões | 131 ms |
| 30 | **607,6 milhões** | 5.342 ms |

A qualidade do limite decide tudo. Se ele está longe da verdade, você está testando tudo.

### Para outros problemas

Você precisa de duas coisas: um jeito de dividir (levar ou não, ir à cidade X ou Y), e um limite otimista. Para o limite, tire uma regra difícil:

| Problema | Versão mais fácil |
|---|---|
| Mochila | os itens podem ser cortados |
| Rota mais curta por todas as cidades | [árvore geradora mínima](minimum-spanning-trees) |
| Números inteiros | [programação linear](linear-programming-formulation-and-duality), com frações |

## Trade-offs

- **Dá para parar no meio**: sempre há uma melhor resposta até agora, e o limite diz a que distância ela está do ideal. Os solvers mostram isso como "gap".
- **O tempo é difícil de prever**: dois problemas do mesmo tamanho podem levar 0,1 ms ou horas.
- **O limite não pode ser pessimista**: se ele diz menos do que é possível, você descarta a melhor resposta sem saber.
- **Um limite caro**: um limite melhor corta mais, mas custa mais a cada passo. Meça os dois.
- **No trabalho real, use um solver**: OR-Tools, HiGHS ou CBC têm décadas de melhorias.

## Documentation Links

- [Hamdy A. Taha, *Operations Research: An Introduction*, 10ª Edição (Pearson, 2017) — Capítulo sobre Programação Linear Inteira (Branch and Bound e enumeração implícita 0-1)](https://www.pearson.com/en-us/subject-catalog/p/operations-research-an-introduction/P200000003528/9780137526567) — book
- [Branch and bound — Wikipedia](https://en.wikipedia.org/wiki/Branch_and_bound) — doc
