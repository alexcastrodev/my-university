---
version: 1.1
updatedAt: 2026-12-24
title: "Boyer-Moore: Varredura da Direita para a Esquerda e Busca de Substring Sublinear"
description: "Para procurar uma frase em um texto de 861 mil letras, ele olhou só 4% delas. Comparar a partir do fim da palavra permite pular. E por que o mesmo algoritmo pode precisar de quase 1 bilhão de comparações."
---
## Objetivo

Dá para ter certeza de que uma frase **não** está em um texto, sem ler o texto inteiro? Dá. Em um texto de 861 mil letras, no Java 25:

| Tamanho do que se procura | Comparações | Parte do texto |
|---|---|---|
| 3 letras | 287.463 | 33% |
| 20 letras | 67.881 | 8% |
| 56 letras | 37.463 | **4%** |

Quanto **maior** a palavra, **menos** trabalho. Parece ao contrário, mas tem um motivo simples: quem compara a partir do fim consegue pular.

Esta lição mostra a versão simplificada, de Horspool, que tem só a ideia principal do Boyer-Moore.

## Casos de Uso

- Procurar em editores e em arquivos grandes. O `grep` do GNU ficou famoso com essa ideia.
- Procurar a assinatura de um vírus ou uma sequência de bytes.

## Aprofundamento

### Compare a partir do fim

Procure `banana` (6 letras). Ponha no começo do texto, e olhe a **última** letra, a posição 6 do texto.

Se há um `x` ali, e não existe `x` em `banana`, então nenhuma posição que cubra esse `x` serve. Você pode pular **6** letras de uma vez, sem olhar as cinco anteriores.

### Quanto pular

Olhe a letra do texto que está embaixo do fim da palavra:

- **Não está na palavra**: pule o tamanho inteiro.
- **Está na palavra**: pule até alinhar a última ocorrência dela, sem contar a última posição.

Para `banana`:

| Letra no texto | Pulo |
|---|---|
| `n` | 1 |
| `a` | 2 |
| `b` | 5 |
| qualquer outra | 6 |

### O código

```java
static int indexOf(String text, String word) {
    int n = text.length(), m = word.length();
    if (m == 0) return 0;
    int[] jump = new int[65536];
    Arrays.fill(jump, m);                          // the letter is not in the word: jump all of it
    for (int j = 0; j < m - 1; j++) jump[word.charAt(j)] = m - 1 - j;

    for (int i = 0; i + m <= n; i += jump[text.charAt(i + m - 1)]) {
        int j = m - 1;                             // compare from the end
        while (j >= 0 && text.charAt(i + j) == word.charAt(j)) j--;
        if (j < 0) return i;
    }
    return -1;
}
```

A tabela tem uma posição para cada `char` possível. Para bytes, bastam 256.

### Comparado com o indexOf

No mesmo texto, com a frase de 56 letras, esta versão levou 0,19 ms, e o `indexOf` do Java, 0,11 ms. Mesmo olhando tudo, o `indexOf` ganha, porque compara muitas letras por instrução.

Então olhar menos letras não é o mesmo que ser mais rápido. **Meça o tempo**, e não só as comparações.

### O caso ruim

Procure `b` seguido de mil `a`, em um texto com 1 milhão de `a`. A cada vez, ele compara mil letras a partir do fim, só acha o erro no `b`, e pula apenas 1. Foram **999.999.000** comparações, e 360 ms.

O Boyer-Moore completo tem uma segunda tabela, que usa o que já bateu. Com mais um ajuste, de Galil, o tempo é garantido. A versão simplificada não tem isso.

## Trade-offs

- **Palavras curtas**: com 2 ou 3 letras, os pulos são pequenos, e não vale a pena.
- **Poucas letras diferentes**: no DNA há só 4. Quase toda letra está na palavra, e os pulos são curtos.
- **Ele precisa voltar**: ele lê do fim para o começo. Para dados que chegam aos poucos, prefira o [KMP](substring-search-kmp).
- **Em Java, comece com o `indexOf`**: esta lição é para entender a ideia, que também aparece em outras buscas.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 5.3 "Substring Search", Boyer-Moore (mismatched-character heuristic), pp. 769-774 — book
- [Princeton Algorithms, 4th Ed. — Substring Search (companion site)](https://algs4.cs.princeton.edu/53substring/) — doc
- [String — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/String.html) — doc
