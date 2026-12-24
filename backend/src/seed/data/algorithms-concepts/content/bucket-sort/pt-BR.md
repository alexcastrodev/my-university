---
version: 1.1
updatedAt: 2026-12-24
title: "Bucket Sort: Ordenação Baseada em Distribuição"
description: "Com números bem espalhados, separar em baldes ordenou 1 milhão em 7 ms, contra 61 ms. Com todos muito próximos, 100 mil levaram 835 ms, contra 5 ms. Como funciona, e por que os dados decidem."
---
## Objetivo

O mesmo código, com dois tipos de dados, no Java 25:

| Dados | Bucket sort | `Arrays.sort` |
|---|---|---|
| 1 milhão de números, bem espalhados de 0 a 1 | **7 ms** | 61 ms |
| 100 mil números, todos muito próximos | **835 ms** | 5 ms |

Na primeira linha, ele é quase 9 vezes mais rápido. Na segunda, mais de 150 vezes mais lento, com 10 vezes menos dados. O código não mudou: os dados mudaram.

Esta lição mostra como o bucket sort funciona, e como saber se os seus dados servem para ele.

## Casos de Uso

- Números aleatórios, ou medições que você sabe que são bem espalhadas em um intervalo.
- Dividir um grande volume de dados em faixas, para ordenar cada faixa em uma máquina.
- Entender por que alguns algoritmos dependem de **como** os dados se distribuem.

## Aprofundamento

### Separe, ordene um pouco, junte

Para n números entre 0 e 1, crie n **baldes** (buckets). Cada um recebe uma faixa pequena. O número `x` vai para o balde `x × n`, arredondado para baixo.

Com 8 números, são 8 baldes, e cada um cobre 0,125:

| Balde | Números |
|---|---|
| 0 | 0,10 e 0,05 |
| 1 | 0,15 |
| 2 | 0,30 |
| 3 | |
| 4 | 0,60 |
| 5 | |
| 6 | 0,75 |
| 7 | 0,95 e 0,90 |

Tudo no balde 1 é menor que tudo no balde 2. Então basta ordenar dentro de cada balde, e ler os baldes em ordem.

### O código

Não é preciso criar uma lista para cada balde. A mesma contagem do [counting sort](counting-sort) diz onde cada balde termina em um único array:

```java
static double[] bucketSort(double[] a) {   // keys from 0 up to, not including, 1
    int n = a.length;
    int[] end = new int[n];
    for (double x : a) end[(int) (x * n)]++;
    for (int b = 1; b < n; b++) end[b] += end[b - 1];
    double[] out = new double[n];
    for (double x : a) out[--end[(int) (x * n)]] = x;
    for (int i = 1; i < n; i++) {   // insertion sort: each key is already close to its place
        double x = out[i];
        int j = i;
        while (j > 0 && out[j - 1] > x) { out[j] = out[j - 1]; j--; }
        out[j] = x;
    }
    return out;
}
```

O último laço é a [ordenação por inserção](elementary-sorts-selection-insertion-shellsort) no array inteiro. Ela é rápida aqui porque nenhum número precisa sair do seu balde: ele só passa pelos vizinhos do mesmo balde.

### Veja a separação

```viz
type: formula
capacity = 8
slot = floor(number(item) * capacity)
---
0.75
0.1
0.3
0.95
0.05
0.6
0.9
0.15
```

### Por que é rápido com dados espalhados

Com n números em n baldes, a média é 1 por balde. Claro que não cai um em cada. No teste com 1 milhão:

- 37% dos baldes ficaram **vazios**;
- o mais cheio tinha **8** números.

Ordenar 8 números por inserção é quase nada. O total é proporcional a n.

### Por que é lento com dados próximos

A ordenação por inserção dentro de um balde com m números custa cerca de m². No mesmo código:

| Dados | Balde mais cheio | Bucket sort | `Arrays.sort` |
|---|---|---|---|
| 1 milhão, bem espalhados | 8 | 7 ms | 61 ms |
| 1 milhão, com mais deles perto de 0 | 31.148 | 100 ms | 62 ms |
| 100 mil, todos no mesmo balde | 100.000 | 835 ms | 5 ms |

A linha do meio é a mais comum na vida real. Preços, salários e tempos de resposta têm muitos valores pequenos e poucos grandes. Nada parece errado, e o ganho já sumiu.

### Proteja-se

- **Olhe antes**: conte quantos caem no balde mais cheio. Se for muito, use outra ordenação.
- **Ordene os baldes grandes com `Arrays.sort`**: o pior caso passa de n² para n × log n.
- **Escolha os limites por uma amostra**: em vez de faixas iguais, pegue alguns itens, ordene, e use-os como limites. Sistemas que ordenam dados em muitas máquinas fazem isso.

## Trade-offs

- **Ele aposta na distribuição**: o [mergesort](mergesort) não se importa com ela. Se você não conhece os dados, não aposte.
- **Ele precisa de um intervalo conhecido**: para números de `min` a `max`, use `(x - min) / (max - min)`. O maior dá exatamente 1, que fica fora do array: ponha-o no último balde.
- **Memória extra**: outro array de números, e um de contadores.
- **Contra um atacante**: quem envia os dados pode pôr tudo em um balde. Não use com dados de estranhos sem a proteção acima.

## Documentation Links

- [Introduction to Algorithms, 4ª Edição — Cormen, Leiserson, Rivest, Stein](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — Capítulo 8 "Sorting in Linear Time", Seção 8.4 "Bucket sort" — doc
- [Bucket sort — Wikipedia](https://en.wikipedia.org/wiki/Bucket_sort) — doc
