---
version: 1.1
updatedAt: 2026-12-24
title: "Ordenação de Strings: LSD e MSD Radix Sort"
description: "Ordenar 1 milhão de códigos de 7 letras sem comparar nenhum par levou 172 ms, contra 327 do Arrays.sort. Com 20 letras, perdeu: 593 contra 300. Como funciona ordenar letra por letra, e quando vale a pena."
---
## Objetivo

Você precisa ordenar 1 milhão de códigos curtos, como placas de carro. O `Arrays.sort` compara pares de textos. Há outro jeito: colocá-los em pilhas por letra, **sem comparar** nenhum texto com outro.

Medido no Java 25, com 1 milhão de textos aleatórios:

| Tamanho de cada texto | `Arrays.sort` | Letra por letra |
|---|---|---|
| 7 letras | 327 ms | **172 ms** |
| 20 letras | **300 ms** | 593 ms |

Ele ganha com códigos curtos, e perde com longos. Esta lição mostra como funciona, e por que isso acontece.

## Casos de Uso

- Placas, CEPs, números de conta, e outros códigos de tamanho fixo.
- Números inteiros, vistos como uma sequência de bytes.
- Montar índices de textos grandes.

## Aprofundamento

### Da última letra para a primeira

Parece ao contrário, mas comece pelo **fim**. Ordene pela última letra, depois pela anterior, até a primeira. Isso se chama LSD (dígito menos significativo primeiro):

| Início | Pela 3ª | Pela 2ª | Pela 1ª |
|---|---|---|---|
| `4PG` | `1IC` | `3CI` | `1IC` |
| `2IY` | `2IC` | `1IC` | `2IC` |
| `3CI` | `4PG` | `2IC` | `2IY` |
| `1IC` | `3CI` | `2IY` | `3CI` |
| `2IC` | `2IY` | `4JZ` | `4JZ` |
| `4JZ` | `4JZ` | `4PG` | `4PG` |

No fim, tudo está em ordem.

### Por que funciona

O segredo é que cada passada é **estável**: se dois textos têm a mesma letra, eles ficam na ordem em que estavam.

Olhe `2IC` e `2IY` na última passada. Os dois começam com `2`, então a passada não muda a ordem entre eles. E essa ordem já estava certa, por causa das passadas anteriores. Se a ordenação não fosse estável, cada passada estragaria a anterior.

### Contar em vez de comparar

Para ordenar por uma letra:

1. Conte quantos textos têm cada letra.
2. Some as contagens, para saber onde cada grupo começa.
3. Copie cada texto para a próxima posição livre do seu grupo.

```java
static void sort(String[] a, int length) {         // every text has the same length, in ASCII
    var out = new String[a.length];
    for (int pos = length - 1; pos >= 0; pos--) {   // from the last letter to the first
        int[] start = new int[129];
        for (String s : a) start[s.charAt(pos) + 1]++;
        for (int c = 0; c < 128; c++) start[c + 1] += start[c];
        for (String s : a) out[start[s.charAt(pos)]++] = s;
        System.arraycopy(out, 0, a, 0, a.length);
    }
}
```

Este código aceita só caracteres ASCII, e textos do mesmo tamanho.

### Por que ele perde com 20 letras

Ele faz uma passada por letra, sempre. Para 20 letras, são 20 passadas por todos os dados.

O `Arrays.sort` compara dois textos só até a primeira letra diferente. Em textos aleatórios, isso acontece logo nas primeiras. Ele quase nunca olha o resto.

### Da primeira para a última

O outro jeito é o MSD (dígito mais significativo primeiro): separe pela primeira letra, e depois ordene cada grupo pela segunda. Ele aceita textos de tamanhos diferentes, e para quando o grupo só tem um.

Mas grupos pequenos são um problema: preparar 128 contadores para ordenar 3 textos é um desperdício. Versões reais mudam para o [insertion sort](elementary-sorts-selection-insertion-shellsort) em grupos pequenos.

## Trade-offs

- **Comece com o `Arrays.sort`**: ele aceita qualquer texto e qualquer ordem. Troque só se você mediu que essa ordenação é um problema.
- **Memória**: ele precisa de um segundo array.
- **Alfabetos reais**: com acentos e outros alfabetos, há milhares de caracteres possíveis, e os contadores crescem.
- **A ordem das pessoas**: para nomes em português, use o `Collator`. A ordem pelo código do caractere põe o `É` depois do `Z`.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 5.1 "String Sorts", pp. 702-725 — book
- [Princeton Algorithms, 4th Ed. — Radix Sorts (companion site)](https://algs4.cs.princeton.edu/51radix/) — doc
- [String#compareTo — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/String.html#compareTo(java.lang.String)) — doc
