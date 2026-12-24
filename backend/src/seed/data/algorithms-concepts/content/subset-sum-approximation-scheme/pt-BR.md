---
version: 1.1
updatedAt: 2026-12-24
title: "Subset Sum: Um Esquema de Aproximação Totalmente Polinomial"
description: "Achar quais valores somam mais perto de um alvo levou 1.351 ms com 22 números. Aceitando um erro de 1%, levou 8 ms, e o erro real foi de 0,01%. Como escolher o erro, e pagar só por ele."
---
## Objetivo

Você tem uma lista de contas, e quer escolher quais pagar hoje, chegando o **mais perto possível** do saldo, sem passar dele. É a **soma de subconjuntos**.

Com valores grandes, cada combinação dá uma soma diferente, e o número de somas dobra a cada conta. Medido no Java 25, com valores de até 1 bilhão:

| Contas | Exato | Aceitando um erro de 1% | Erro real |
|---|---|---|---|
| 20 | 283 ms | 5,9 ms | 0,03% |
| 22 | 1.351 ms | **8,4 ms** | 0,01% |
| 100 | impossível | 1.343 ms | no máximo 0,003% |

Você **escolhe** o erro, e o tempo depende dele. Isso se chama esquema de aproximação. Esta lição mostra como funciona, com uma ideia: jogar fora somas quase iguais.

## Casos de Uso

- Escolher pagamentos ou arquivos que encham um limite.
- Dividir trabalho entre duas máquinas de forma equilibrada.
- Aprender uma técnica que também serve para a mochila.

## Aprofundamento

### O jeito exato: todas as somas possíveis

Comece com a soma 0. Para cada valor, some a cada soma que já existe. Com 1, 4 e 5:

| Depois de | Somas possíveis |
|---|---|
| começo | 0 |
| 1 | 0, 1 |
| 4 | 0, 1, 4, 5 |
| 5 | 0, 1, 4, 5, 6, 9, 10 |

No fim, pegue a maior que não passa do alvo. O problema é que a lista pode dobrar a cada passo. Com 100 valores, não caberia em nenhum computador.

### Jogando fora quase gêmeas

Se você tem as somas 1.000.000 e 1.000.003, precisa das duas? Para um erro de 1%, não. Guarde a primeira, e pule as que estão perto demais dela:

```java
static long closest(int[] values, long target, double error) {   // error 0: exact
    double step = 1 + error / (2.0 * values.length);
    var sums = new TreeSet<Long>(List.of(0L));
    for (int value : values) {
        var next = new TreeSet<Long>(sums);
        for (long s : sums) if (s + value <= target) next.add(s + value);
        sums = new TreeSet<>();
        double last = -1;
        for (long s : next) if (s > last * step) { sums.add(s); last = s; }   // skip near twins
    }
    return sums.last();
}
```

Cada valor pode acrescentar um pouco mais de erro. Por isso o erro permitido é dividido pelo número de valores: `error / (2 * n)`. No fim, o total fica dentro do limite.

Ela sempre joga fora a **maior** das duas gêmeas. Então a soma guardada é uma soma real, e nunca passa do alvo.

### Por que a lista fica pequena

As somas guardadas crescem pelo menos uma pequena porcentagem de cada vez. De 1 a 5 bilhões, com passos desse tamanho, há um número limitado delas. A lista não dobra mais.

O tempo cresce com o número de valores e com `1 / erro`, sempre de forma polinomial. Um erro 10 vezes menor custa cerca de 10 vezes mais, e não um bilhão de vezes mais.

É o melhor tipo de aproximação que um [problema difícil](p-vs-np-and-reducibility) pode ter. Poucos têm: para a [cobertura de vértices](approximation-algorithms-vertex-cover), não é possível escolher o erro, a não ser que P = NP.

### Se os valores são pequenos

Se o alvo vai até alguns milhões, não é preciso aproximar. Use uma tabela com uma posição para cada soma, como na [mochila](knapsack-01-vs-fractional). É exato e rápido.

A aproximação é para **números grandes**.

## Trade-offs

- **O erro real costuma ser muito menor**: nos testes, 1% permitido deu 0,03% ou menos.
- **Ela dá a soma, e não as contas**: para saber quais, guarde de onde cada soma veio.
- **Valores negativos**: esta versão não os aceita.
- **Dinheiro**: use números inteiros, em centavos. E explique a quem usa que o resultado é aproximado.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4ª Edição, Capítulo 35 "Approximation Algorithms", Seção 35.5 "The subset-sum problem", pp. 1124-1130](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
