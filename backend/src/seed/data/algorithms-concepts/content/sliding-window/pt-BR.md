---
version: 1.1
updatedAt: 2026-12-24
title: "Sliding Window: Intervalos Contíguos em O(n) Amortizado"
description: "A maior soma de 10 mil números seguidos levou 4,1 segundos somando tudo de novo e 0,8 ms deslizando a janela. Como atualizar em vez de recalcular, e por que números negativos quebram a versão que cresce e encolhe."
---
## Objetivo

Em uma lista de 1 milhão de números, qual grupo de k números seguidos tem a maior soma? Medido no Java 25:

| Tamanho do grupo | Somando tudo de novo | Deslizando |
|---|---|---|
| 10 | 4,5 ms | 0,8 ms |
| 1.000 | 413 ms | 0,8 ms |
| 10.000 | **4.143 ms** | **0,8 ms** |

Dois grupos vizinhos são quase iguais: um número sai e outro entra. Uma **janela deslizante** atualiza a soma com esses dois, e não repete o resto. O tamanho do grupo deixa de importar.

Esta lição mostra a janela de tamanho fixo, a que cresce e encolhe, e quando a ideia dá uma resposta errada.

## Casos de Uso

- A média dos últimos 7 dias, para cada dia.
- Limitar requisições: quantas este cliente fez no último minuto.
- O maior ou o menor trecho de uma lista ou texto que atende a uma condição.

## Aprofundamento

### Tamanho fixo

```java
static long maxSum(int[] a, int size) {   // size from 1 to a.length
    long sum = 0;
    for (int i = 0; i < size; i++) sum += a[i];
    long best = sum;
    for (int i = size; i < a.length; i++) {
        sum += a[i] - a[i - size];   // one enters, one leaves
        best = Math.max(best, sum);
    }
    return best;
}
```

Cada número entra uma vez e sai uma vez. São 2 operações por número, com uma janela de 10 ou de 10 mil.

### Uma janela que cresce e encolhe

Qual é o maior trecho de um texto sem letras repetidas? Agora o tamanho muda. O lado direito sempre avança. O lado esquerdo só avança quando a janela quebra a regra.

```java
static int longestWithoutRepeat(String s) {
    var last = new HashMap<Character, Integer>();
    int left = 0, best = 0;
    for (int right = 0; right < s.length(); right++) {
        Integer seen = last.put(s.charAt(right), right);
        if (seen != null && seen >= left) left = seen + 1;
        best = Math.max(best, right - left + 1);
    }
    return best;
}
```

Com `abcabcbb`:

| Entra | Janela | Tamanho |
|---|---|---|
| a | `a` | 1 |
| b | `ab` | 2 |
| c | `abc` | **3** |
| a | `bca` | 3 |
| b | `cab` | 3 |
| c | `abc` | 3 |
| b | `cb` | 2 |
| b | `b` | 1 |

A condição `seen >= left` é fácil de esquecer. A última posição de uma letra pode ser de **antes** da janela, e aí ela não importa.

### O menor que basta

A pergunta contrária: qual é o menor trecho com soma de pelo menos `target`? Agora encolha enquanto a janela **ainda** atende à condição:

```java
static int shortestWithSum(int[] a, long target) {   // a has no negative numbers
    int left = 0, best = Integer.MAX_VALUE;
    long sum = 0;
    for (int right = 0; right < a.length; right++) {
        sum += a[right];
        while (left <= right && sum >= target) {
            best = Math.min(best, right - left + 1);
            sum -= a[left++];
        }
    }
    return best == Integer.MAX_VALUE ? -1 : best;
}
```

### Por que dois laços não são n²

Há um `while` dentro do `for`, mas o `left` nunca volta. Na execução inteira ele avança no máximo n vezes, não importa em qual passo. Some os n passos do `right`, e são no máximo 2n. É o mesmo raciocínio da [análise amortizada](amortized-analysis).

### Quando dá uma resposta errada

A janela que encolhe supõe que tirar um número diminui a soma. Com um número negativo, tirar **aumenta**. Com `[5, -4, 3, 4]` e alvo 7:

- o código responde 4, a lista inteira;
- a resposta certa é 2, com `3 + 4`.

Quando o 4 entra, a soma é 8. O código tira o 5, a soma cai para 3, e ele para. Ele nunca vê que, tirando também o -4, a soma voltaria para 7.

A regra: a janela que cresce e encolhe funciona quando **aumentá-la só empurra para um lado**. Com negativos, você precisa de outra técnica, como somas acumuladas. A janela de tamanho fixo não tem esse problema, porque não toma decisões.

## Trade-offs

- **Só itens vizinhos**: se você pode pular itens, é outro tipo de problema, como a [maior subsequência comum](longest-common-subsequence).
- **É preciso poder desfazer**: uma soma se desfaz subtraindo. O máximo não: quando o maior sai, quem é o novo maior? Para isso, guarde uma fila com os candidatos.
- **Números decimais acumulam erro**: com `double`, a soma da janela em `[1e16, 1, 1]` com tamanho 2 terminou em 0, e o certo é 2. Recalcule de vez em quando.
- **Letras e `char`**: `ação` funciona, mas um emoji usa dois `char` em Java. Para texto real, use `codePoints()`.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Capítulo 16 "Amortized Analysis," Seção 16.1 (o método agregado do qual o limite O(n) desta técnica depende) — book
- Jon Bentley, *Programming Pearls*, 2ª Edição (Addison-Wesley, 2000) — Coluna 8, "Algorithm Design Techniques" — a evolução do problema do subarray de soma máxima de uma força bruta cúbica pra uma única varredura linear, o ancestral intelectual direto da forma do sliding window — book
