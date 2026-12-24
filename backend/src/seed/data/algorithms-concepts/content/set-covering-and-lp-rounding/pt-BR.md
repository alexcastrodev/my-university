---
version: 1.1
updatedAt: 2026-12-24
title: "Set Covering, Randomização & LP Rounding"
description: "Qual é o menor número de testes que cobre todo o código? Escolher sempre o que cobre mais usou 5,29 contra 4,96 do melhor. Mas em um caso montado de propósito, usou 10 onde bastavam 2."
---
## Objetivo

Você tem 2.000 testes, e eles levam horas. Qual é o **menor grupo** que ainda passa por todas as linhas do código?

É a **cobertura de conjuntos**. É um dos [problemas difíceis](p-vs-np-and-reducibility), mas uma regra simples vai longe: escolha sempre a opção que cobre mais coisas **que ainda faltam**. Medido no Java 25:

| Caso | Regra | Melhor |
|---|---|---|
| Aleatório, 30 coisas e 15 opções (média de 100) | 5,29 | 4,96 |
| Montado para dar errado, 14 coisas | 3 | 2 |
| Montado para dar errado, 126 coisas | 6 | 2 |
| Montado para dar errado, 2.046 coisas | **10** | 2 |

Esta lição mostra a regra, quão ruim ela pode ser, e outra técnica, que parte de um problema mais fácil.

## Casos de Uso

- Escolher os testes que rodam a cada commit.
- Onde instalar antenas, depósitos ou pontos de uma CDN.
- O menor grupo de pessoas que tem todas as habilidades de um projeto.

## Aprofundamento

### A regra

```java
static List<Integer> setCover(List<BitSet> options, int size) {
    var missing = new BitSet();
    missing.set(0, size);
    var chosen = new ArrayList<Integer>();
    while (!missing.isEmpty()) {
        int best = -1, most = 0;
        for (int i = 0; i < options.size(); i++) {
            var gain = (BitSet) options.get(i).clone();
            gain.and(missing);
            if (gain.cardinality() > most) { most = gain.cardinality(); best = i; }
        }
        if (best == -1) throw new IllegalArgumentException("impossible to cover everything");
        chosen.add(best);
        missing.andNot(options.get(best));
    }
    return chosen;
}
```

O que importa é o **ganho**, e não o tamanho. Uma opção com 100 coisas que você já tem vale zero.

### Por que pode dar errado

No caso ruim, duas opções, lado a lado, cobrem tudo. Mas há uma terceira que cobre um pouco **mais** que cada uma delas, pegando metade de cada uma. A regra pega essa. E depois há outra, que cobre um pouco mais que a metade do resto. E assim por diante.

Cada vez que o tamanho dobra, ela usa mais uma.

### O limite

Há uma prova de que ela nunca usa mais que cerca de **ln n** vezes o melhor, em que n é o número de coisas. Para 2.046 coisas, são cerca de 8 vezes.

E, a não ser que P = NP, nenhum algoritmo rápido garante algo muito melhor que isso. A regra simples é, na teoria, quase a melhor possível.

### Se as opções têm preço

Escolha o menor **preço por coisa nova**. Uma opção que custa 10 e cobre 5 (2 cada) ganha de uma que custa 9 e cobre 3 (3 cada). A garantia é a mesma.

### Outro jeito: resolver um mais fácil, e arredondar

Alguns problemas ficam fáceis se você aceita **pedaços**. "Use 0,5 desta câmera" não faz sentido, mas a [programação linear](linear-programming-formulation-and-duality) resolve isso rápido.

Para a [cobertura de vértices](approximation-algorithms-vertex-cover), com câmeras de preços diferentes:

1. Cada câmera recebe um número entre 0 e 1. Em cada corredor, as duas pontas precisam somar pelo menos 1.
2. Ache os valores mais baratos com programação linear.
3. **Arredonde**: quem tem 0,5 ou mais vira 1. Os outros, 0.

Todo corredor tem uma câmera: se dois números somam 1, um deles é pelo menos 0,5. E o preço no máximo dobra, porque ninguém subiu mais que de 0,5 para 1.

Como a solução com pedaços nunca é mais cara que a real, o resultado custa no máximo **o dobro do melhor**. E aqui preços diferentes não são problema.

## Trade-offs

- **A média é boa, o pior caso é raro**: em dados aleatórios, a regra ficou 7% acima do melhor.
- **No fim, tente tirar**: percorra as escolhidas, e retire as que ficaram desnecessárias. É barato, e às vezes ajuda.
- **Dados grandes**: não recalcule tudo a cada passo. O ganho de uma opção nunca sobe, então guarde-as em um [heap](binary-heaps-and-heapsort) e atualize só a primeira.
- **Para ter o melhor, use um solver**: com centenas de opções, a programação inteira muitas vezes resolve em segundos. Isso eu não medi aqui.
- **Menos testes, menos segurança**: cobrir uma linha não é o mesmo que testá-la. Rode o conjunto completo em algum momento.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4ª Edição, Capítulo 35 "Approximation Algorithms", Seção 35.3 "The set-covering problem" e Seção 35.4 "Randomization and linear programming", pp. 1115-1124](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
