---
version: 1.1
updatedAt: 2026-12-24
title: "A FFT e a Multiplicação de Polinômios em Θ(n lg n)"
description: "Multiplicar duas sequências de 100 mil números foi de 3 segundos para 88 ms com a FFT. O mesmo algoritmo achou as duas notas escondidas em um som com ruído. O que ela faz, e quando o resultado sai errado."
---
## Objetivo

Um som é uma lista de números. Quais notas estão nele? A **transformada de Fourier** responde. A **FFT** é o jeito rápido de calculá-la, e está no seu telefone, no MP3, no Wi-Fi, e em imagens médicas.

Ela também resolve um problema que parece não ter nada a ver com som: multiplicar duas sequências longas. Medido no Java 25:

| Números em cada uma | Todos com todos | Com FFT |
|---|---|---|
| 1.000 | **0,2 ms** | 1,1 ms |
| 10.000 | 26 ms | **11 ms** |
| 100.000 | 3.061 ms | **88 ms** |

Esta lição explica a ideia sem a matemática pesada, e mostra quando o resultado sai errado.

## Casos de Uso

- Analisar som, vibração e sinais de rádio.
- Comprimir imagens e música.
- Multiplicar números muito grandes.
- Aplicar filtros: desfoque em uma imagem, eco em um som.

## Aprofundamento

### Achando as notas

Criei 4.096 pontos de um som com duas notas: uma que vai e volta 440 vezes, e uma mais fraca, 1.000 vezes. Somei bastante ruído aleatório. Na lista de números, não se vê nada.

A FFT dá a força de cada frequência:

| Frequência | Força |
|---|---|
| **440** | 2.044 |
| **1000** | 1.032 |
| 1782 (o ruído mais forte) | 188 |

As duas notas aparecem claramente, e a primeira com o dobro da força da segunda, como eu as tinha criado.

### Multiplicando sequências

Multiplicar 12 por 34 do jeito que você aprendeu na escola é isto: cada dígito com cada dígito, somando os da mesma posição.

`[2, 1] × [4, 3] = [8, 10, 3]`, que é 8 + 100 + 300 = 408.

Com 100 mil dígitos em cada um, são 10 bilhões de multiplicações.

### O desvio que é mais rápido

Uma lista de números pode ser vista como uma curva: `2 + 1x`. E uma curva pode ser descrita de dois jeitos:

- pelos **números** na frente de cada x;
- por **pontos** pelos quais ela passa.

Multiplicar duas curvas pelos números é lento. Pelos pontos, é trivial: em cada x, multiplique um valor pelo outro. Então:

```mermaid
graph LR
  A["Números"] -->|FFT| B["Pontos"]
  B -->|"multiplique um a um"| C["Pontos do resultado"]
  C -->|"FFT de volta"| D["Números do resultado"]
```

### Por que a FFT é rápida

Calcular um ponto usa todos os n números. Com n pontos, seria n² de novo. O truque é escolher pontos muito especiais, distribuídos em volta de um círculo de números complexos.

Com eles, o problema de tamanho n vira dois de tamanho n/2: os números nas posições **pares** e os das **ímpares**. E as duas metades servem para dois pontos ao mesmo tempo. É a mesma divisão do [merge sort](mergesort), e o mesmo tempo: `n log n`.

### O código

`re` e `im` são as duas partes de cada número complexo.

```java
static void fft(double[] re, double[] im, boolean back) {  // the size is a power of 2
    int n = re.length;
    if (n == 1) return;
    double[] evenRe = new double[n / 2], evenIm = new double[n / 2];
    double[] oddRe = new double[n / 2], oddIm = new double[n / 2];
    for (int i = 0; i < n / 2; i++) {
        evenRe[i] = re[2 * i]; evenIm[i] = im[2 * i];
        oddRe[i] = re[2 * i + 1]; oddIm[i] = im[2 * i + 1];
    }
    fft(evenRe, evenIm, back);
    fft(oddRe, oddIm, back);
    for (int k = 0; k < n / 2; k++) {
        double angle = (back ? 2 : -2) * Math.PI * k / n;
        double cos = Math.cos(angle), sin = Math.sin(angle);
        double r = oddRe[k] * cos - oddIm[k] * sin, i = oddRe[k] * sin + oddIm[k] * cos;
        re[k] = evenRe[k] + r;         im[k] = evenIm[k] + i;
        re[k + n / 2] = evenRe[k] - r; im[k + n / 2] = evenIm[k] - i;
    }
}

static long[] multiply(int[] a, int[] b) {                 // a[i] multiplies x to the power i
    int size = Integer.highestOneBit(a.length + b.length) * 2;
    double[] aRe = new double[size], aIm = new double[size], bRe = new double[size], bIm = new double[size];
    for (int i = 0; i < a.length; i++) aRe[i] = a[i];
    for (int i = 0; i < b.length; i++) bRe[i] = b[i];
    fft(aRe, aIm, false);
    fft(bRe, bIm, false);
    for (int i = 0; i < size; i++) {                       // one simple product for each point
        double r = aRe[i] * bRe[i] - aIm[i] * bIm[i];
        aIm[i] = aRe[i] * bIm[i] + aIm[i] * bRe[i];
        aRe[i] = r;
    }
    fft(aRe, aIm, true);
    long[] out = new long[a.length + b.length - 1];
    for (int i = 0; i < out.length; i++) out[i] = Math.round(aRe[i] / size);
    return out;
}
```

### Quando o resultado sai errado

A FFT usa `double`, que arredonda. No fim, o `Math.round` conserta, se o erro é menor que 0,5. Multipliquei duas sequências de 65.536 números:

| Números até | Resultados errados |
|---|---|
| 1.000 | 0 |
| 100.000 | 0 |
| 1.000.000 | **121.494 de 131.071** |

Não há aviso. Se o tamanho vezes o quadrado do maior número se aproxima de 10¹⁵, desconfie. A solução é dividir os números em partes menores, ou usar a versão com números inteiros e restos, chamada NTT.

## Trade-offs

- **Sequências pequenas**: o jeito simples ganha. Boas bibliotecas trocam sozinhas: o `BigInteger` usa outros métodos conforme o tamanho.
- **Tamanho em potência de 2**: complete com zeros. Se você esquecer de deixar espaço para o resultado, o fim se mistura com o começo.
- **Para uso real, escolha uma biblioteca**: esta versão cria muitos arrays. JTransforms e FFTW são muito mais rápidas.
- **Uma frequência que muda com o tempo**: a FFT diz quais notas existem, e não **quando**. Para isso, corte o som em pedaços curtos.

## Documentation Links

- [Introduction to Algorithms, 4th Edition](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — Cormen, Leiserson, Rivest, Stein — Chapter 30 "Polynomials and the FFT", Sections 30.1-30.3, pp. 879-898 — doc
