---
version: 1.1
updatedAt: 2026-12-24
title: "Quickselect: Encontrando o k-ésimo Menor Elemento em Tempo Linear"
description: "A mediana de 10 milhões de números levou 539 ms ordenando tudo, e 59 ms olhando só o lado que importa. Como achar o k-ésimo menor, quando um heap é melhor, e como nunca ter um caso ruim."
---
## Objetivo

Qual é a mediana de 10 milhões de números? Medido no Java 25:

| Como | Tempo |
|---|---|
| `Arrays.sort`, e depois pegar o do meio | 539 ms |
| Quickselect | **59 ms** |

Ordenar responde a uma pergunta muito maior: o lugar de **cada** número. Nós pedimos só um. O quickselect usa o passo de divisão do [quicksort](quicksort), e depois ignora o lado onde a resposta não pode estar.

Esta lição mostra como ele funciona, quando um heap é melhor, e como se proteger do caso ruim.

## Casos de Uso

- A mediana, ou o percentil 95, de uma lista de tempos de resposta.
- Achar a nota de corte dos 10% melhores.
- Escolher um bom ponto para dividir dados ao meio, como fazem algumas árvores de busca.

## Aprofundamento

### Divida, e fique só com um lado

Escolha um item, o **pivô**. Ponha os menores à esquerda e os maiores à direita. Agora você sabe onde está a posição que procura:

- à esquerda: esqueça a direita;
- à direita: esqueça a esquerda;
- entre as duas: é o pivô, e acabou.

```java
static int select(int[] a, int k) {
    var random = ThreadLocalRandom.current();
    int lo = 0, hi = a.length - 1;
    while (lo < hi) {
        int pivot = a[random.nextInt(lo, hi + 1)];
        int i = lo, j = hi;
        while (i <= j) {
            while (a[i] < pivot) i++;
            while (a[j] > pivot) j--;
            if (i <= j) {
                int t = a[i]; a[i] = a[j]; a[j] = t;
                i++; j--;
            }
        }
        if (k <= j) hi = j;        // k is on the left
        else if (k >= i) lo = i;   // k is on the right
        else return a[k];          // k is between the two: it is the pivot
    }
    return a[k];
}
```

O `k` começa em 0: o menor é `k = 0`, e a mediana de 9 números é `k = 4`.

### Veja acontecer

O quinto menor de 9 números. Neste desenho, o pivô é o do meio, para ficar fácil de seguir. No código, ele é sorteado.

```viz
type: moves
mark 4 | Posições 0 a 8. O pivô é 1.
swap 0 4 | 7 vai para a parte da direita, e 1 para a da esquerda.
mark 4 | A posição 4 está à direita. Esqueça tudo antes da posição 1.
mark 4 | Posições 1 a 8. O pivô é 7.
swap 2 8 | 9 vai para a parte da direita, e 5 para a da esquerda.
swap 4 7 | 7 vai para a parte da direita, e 6 para a da esquerda.
swap 5 6 | 8 vai para a parte da direita, e 3 para a da esquerda.
mark 4 | A posição 4 está à esquerda. Esqueça tudo depois da posição 5.
mark 3 | Posições 1 a 5. O pivô é 4.
swap 2 5 | 5 vai para a parte da direita, e 3 para a da esquerda.
mark 4 | A posição 4 está à direita. Esqueça tudo antes da posição 4.
mark 4 | Posições 4 a 5. O pivô é 6.
swap 4 5 | 6 vai para a parte da direita, e 5 para a da esquerda.
mark 4 | A posição 4 está à esquerda. Esqueça tudo depois da posição 4.
mark 4 | A resposta é 5. Os outros nunca foram postos em ordem.
---
7
2
9
4
1
8
3
6
5
```

### Por que é linear

Suponha que cada divisão jogue metade fora. O trabalho é n + n/2 + n/4 + n/8 e assim por diante. Essa soma nunca chega a 2n. O quicksort precisa descer pelos dois lados, então faz cerca de n em **cada** nível, e são log n níveis.

Na prática, a divisão não é exatamente no meio. Com 100 mil números, a mediana levou 349 mil comparações em média, cerca de 3,5 por número.

### O caso ruim

Se o pivô for sempre o menor, cada divisão joga fora um único item. Isso acontece quando o código usa o primeiro item como pivô e a lista já está em ordem. Para a mediana de 100 mil números:

| Pivô | Lista | Comparações |
|---|---|---|
| Primeiro item | Embaralhada | 473 mil |
| Primeiro item | Em ordem | **3,75 bilhões** |
| Sorteado | Em ordem | 349 mil em média, 718 mil na pior de 200 execuções |

Sortear o pivô não elimina o caso ruim. Faz com que ele dependa da sorte, e não dos dados. Ninguém consegue preparar uma lista que seja sempre ruim.

### Uma garantia, por um preço

Existe um jeito de escolher o pivô que **nunca** dá errado, chamado **mediana das medianas**:

1. Separe os números em grupos de 5, e pegue a mediana de cada grupo.
2. Ache a mediana dessas medianas, com o mesmo algoritmo.
3. Use-a como pivô. Ela sempre deixa pelo menos cerca de 30% dos números de cada lado.

O pior caso passa a ser linear. O preço é o trabalho extra: 183 ms no mesmo teste, contra 59 ms com o pivô sorteado. Por isso é raro usá-la desde o começo. Algumas bibliotecas começam pelo jeito rápido, e mudam para este se as divisões forem mal.

### Os 100 maiores: use um heap

Para achar os 100 maiores de 10 milhões, uma `PriorityQueue` com 100 lugares levou **14 ms**, e o quickselect, 35 ms. Quase todo número é menor que o menor dos 100, e é descartado com uma comparação.

O [heap](binary-heaps-and-heapsort) também não muda a lista, não precisa de todos os dados na memória, e funciona com dados que continuam chegando.

## Trade-offs

- **Uma resposta ou muitas**: para 1 ou 2 posições, quickselect. Se você vai pedir muitas posições diferentes, ordene uma vez.
- **Ele muda a lista**: os itens trocam de lugar. Trabalhe em uma cópia se a ordem importa. O tempo da cópia não está nas medições acima.
- **Não está no JDK**: não há um método pronto. Para listas pequenas, ordene e pegue a posição: é uma linha, e não tem erros para achar.
- **Dados que não cabem na memória**: nenhum dos dois. Resumos aproximados, como o t-digest, dão percentis com pouca memória e um erro pequeno.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 2.5 "Applications" (depois de priority queues), `select()`, pp. 346-347 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 9 "Medians and Order Statistics", Seções 9.1-9.3, pp. 229-241 — book
- [Princeton Algorithms, 4th Ed. — Quicksort (site complementar, referência de partitioning)](https://algs4.cs.princeton.edu/23quicksort/) — doc
- [PriorityQueue — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/PriorityQueue.html) — doc
