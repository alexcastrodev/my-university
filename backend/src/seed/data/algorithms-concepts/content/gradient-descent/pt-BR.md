---
version: 1.1
updatedAt: 2026-12-24
title: Gradiente Descendente
description: "Para achar o preço de casas, foi preciso 1 milhão de passos. Pondo os números na mesma escala, bastaram 50. Com um passo um pouco maior, a resposta explodiu. A ideia por trás do treino dos modelos de IA."
---
## Objetivo

Você está em uma montanha, na neblina, e quer chegar ao fundo. Não dá para ver nada, mas você sente a inclinação do chão. Então dá um passo para baixo, sente de novo, e repete.

Isso é o **gradiente descendente**. É assim que redes neurais e modelos de linguagem são treinados: a "altura" é o erro, e cada passo o diminui um pouco.

Usei-o para achar a relação entre o tamanho e o preço de 200 casas, no Java 25:

| Números | Tamanho do passo | Passos |
|---|---|---|
| Como vieram | 0,0001 | **nunca**: virou `NaN` |
| Como vieram | 0,00005 | 1.000.000 |
| Na mesma escala | 0,1 | **50** |

Esta lição mostra o código, como escolher o passo, e por que a escala muda tudo.

## Casos de Uso

- Treinar redes neurais e outros modelos.
- Ajustar uma curva a dados.
- Minimizar qualquer função suave, quando não há uma fórmula pronta.

## Aprofundamento

### A inclinação diz para onde ir

A derivada diz quanto o erro sobe se você aumentar um pouco o número. Se ela é positiva, diminua. Se é negativa, aumente. Ou seja: **ande contra ela**.

`novo = antigo - passo × inclinação`

Perto do fundo, a inclinação é pequena, e os passos ficam curtos sozinhos.

### O tamanho do passo

Procurei o fundo de `x²`, que é 0, começando em 10:

| Passo | Primeiras posições | O que acontece |
|---|---|---|
| 0,1 | 8; 6,4; 5,1; 4,1; 3,3 | chega devagar |
| 0,9 | -8; 6,4; -5,1; 4,1; -3,3 | pula de um lado para o outro, mas chega |
| 1,1 | -12; 14,4; -17,3; 20,7; -24,9 | **se afasta cada vez mais** |

Pequeno demais, demora. Grande demais, explode. Em IA, esse número se chama **learning rate**, e é o primeiro a ajustar.

### Traçando a melhor reta

Horas de estudo e nota: 1 → 52, 2 → 61, 3 → 68, 4 → 81, 5 → 88. Qual reta passa mais perto?

```java
static double[] fitLine(double[] x, double[] y, double rate, int steps) {   // y is about a * x + b
    double a = 0, b = 0;
    for (int s = 0; s < steps; s++) {
        double slopeA = 0, slopeB = 0;
        for (int i = 0; i < x.length; i++) {
            double error = a * x[i] + b - y[i];
            slopeA += 2 * error * x[i] / x.length;
            slopeB += 2 * error / x.length;
        }
        a -= rate * slopeA;                    // walk against the slope
        b -= rate * slopeB;
    }
    return new double[] {a, b};
}
```

Com passo de 0,05 e 1.000 passos, ele chega a `nota = 9,2 × horas + 42,4`, a resposta exata. Com 0,1, depois de só 10 passos, o `a` já era -424.

### Por que a escala muda tudo

Nas casas, o tamanho vai até 200, e o outro número é sempre 1. A inclinação de um é milhares de vezes mais forte que a do outro. Um passo seguro para o primeiro é minúsculo para o segundo.

A montanha vira um vale comprido e estreito: você bate nas paredes, e quase não avança.

A solução é uma linha: subtraia a média e divida pelo desvio padrão. O vale vira uma tigela redonda, e 50 passos bastam.

Se o seu treino não converge, confira isso **antes** de mudar o modelo.

### Ele pode parar no vale errado

A função `x⁴ - 3x² + x` tem dois vales:

| Começo | Chega em | Altura |
|---|---|---|
| -2 | -1,30 | **-3,51** |
| 2 | 1,13 | -1,07 |

Quem começa à direita para no vale pior, e não sabe. Para uma reta, isso não acontece: só há um vale. Para redes neurais, há muitos, mas na prática vários deles são bons o bastante.

### Com muitos dados

Calcular a inclinação com todos os dados a cada passo é lento. Use uma pequena parte aleatória, como 32 exemplos. A direção fica um pouco errada, mas você dá muito mais passos. É o gradiente descendente **estocástico** (SGD). O Adam, muito usado, também ajusta o passo de cada número.

## Trade-offs

- **Para uma reta, há uma fórmula direta**: use uma biblioteca. Este serve para quando não há fórmula, ou há dados demais para ela.
- **Quando parar**: quando o erro quase para de cair, ou quando começa a subir em dados que o modelo não viu.
- **`NaN` quer dizer um passo grande demais**, quase sempre. Divida por 10.
- **Ele precisa de uma inclinação**: se a função tem degraus, como "número de acertos", troque-a por uma suave.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Section 33.3 "Gradient descent", pp. 1023-1037](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
