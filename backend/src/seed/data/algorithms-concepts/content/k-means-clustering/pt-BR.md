---
version: 1.1
updatedAt: 2026-12-24
title: "K-Means Clustering e o Procedimento de Lloyd"
description: "Em dados com 10 grupos claros, o k-means achou os certos em só 16 de 200 tentativas. Escolhendo melhor o começo, 127. Como ele funciona, como escolher o número de grupos, e o erro que ignora metade dos dados."
---
## Objetivo

Você tem milhares de clientes e quer dividi-los em grupos parecidos, sem dizer antes quais são os grupos. O **k-means** faz isso com dois passos que se repetem.

Ele é simples, e é fácil confiar demais nele. Criei 2.000 pontos em 10 grupos muito claros, e rodei 200 vezes no Java 25:

| Como escolher o começo | Achou os grupos certos |
|---|---|
| Pontos aleatórios | **16** de 200 |
| Pontos longe uns dos outros | **127** de 200 |

Nas outras tentativas ele terminou sem nenhum erro, com a resposta errada. Esta lição mostra o algoritmo, e como não cair nisso.

## Casos de Uso

- Dividir clientes, produtos ou documentos em grupos.
- Reduzir as cores de uma imagem.
- Acelerar a busca por semelhança: olhe só nos grupos mais próximos.

## Aprofundamento

### Dois passos

Escolha `k` centros. Depois repita:

1. Cada ponto vai para o **centro mais próximo**.
2. Cada centro vai para o **meio** dos seus pontos.

Pare quando nenhum ponto mudar de grupo.

```java
static double[][] kMeans(double[][] points, double[][] centers) {
    int[] group = new int[points.length];
    Arrays.fill(group, -1);
    for (boolean changed = true; changed; ) {
        changed = false;
        for (int i = 0; i < points.length; i++) {           // 1. each point goes to the nearest center
            int best = 0;
            for (int c = 1; c < centers.length; c++)
                if (distance(points[i], centers[c]) < distance(points[i], centers[best])) best = c;
            if (group[i] != best) { group[i] = best; changed = true; }
        }
        double[][] sum = new double[centers.length][points[0].length];
        int[] size = new int[centers.length];
        for (int i = 0; i < points.length; i++) {           // 2. each center goes to the middle of its points
            size[group[i]]++;
            for (int d = 0; d < sum[0].length; d++) sum[group[i]][d] += points[i][d];
        }
        for (int c = 0; c < centers.length; c++)
            if (size[c] > 0) for (int d = 0; d < sum[0].length; d++) centers[c][d] = sum[c][d] / size[c];
    }
    return centers;
}

static double distance(double[] a, double[] b) {            // squared: enough for comparing
    double sum = 0;
    for (int d = 0; d < a.length; d++) sum += (a[d] - b[d]) * (a[d] - b[d]);
    return sum;
}
```

Cada passo diminui a distância total, ou a deixa igual. Então ele sempre para. Com 1 milhão de pontos e 10 grupos, levou 3,5 segundos.

### Por que ele erra

Ele desce até o vale mais próximo, como no [gradiente descendente](gradient-descent). Se dois centros começam no mesmo grupo, eles o dividem ao meio. E outro centro fica com dois grupos. Nenhum movimento pequeno conserta isso.

Em média, com o começo aleatório, a distância total foi 4,4 vezes a da melhor. No pior caso, 8,9 vezes.

### Um começo melhor

**k-means++**: o primeiro centro é aleatório. Para os próximos, sorteie um ponto com chance proporcional ao **quadrado da distância** ao centro mais próximo. Quem está longe tem mais chance.

Foi de 8% para 64% de acertos. E, como cada tentativa é independente, **rode várias vezes e fique com o menor total**. Com 5 tentativas, pela conta, a chance de uma acertar passa de 99%.

### Quantos grupos?

O algoritmo não diz. Mais grupos sempre dão uma distância menor, então não adianta escolher a menor. Olhe onde ela **para de cair rápido**:

| k | Distância total |
|---|---|
| 7 | 32.988 |
| 8 | 23.300 |
| 9 | 13.427 |
| **10** | **3.842** |
| 11 | 3.674 |
| 12 | 3.524 |

Até 10, cada grupo ajuda muito. Depois, quase nada. Em dados reais, esse cotovelo raramente é tão claro.

### O erro da escala

Agrupei 1.000 clientes por idade (18 a 79) e renda (1.000 a 20.000). Os três centros:

| Idade média | Renda média |
|---|---|
| 49 | 4.210 |
| 49 | 10.846 |
| 47 | 17.053 |

A idade **não** teve influência. Uma diferença de 1.000 na renda pesa muito mais que uma de 50 anos. Ponha tudo na mesma escala antes: subtraia a média, e divida pelo desvio padrão.

## Trade-offs

- **Ele só acha grupos redondos**: com grupos em forma de anel ou de faixa, use DBSCAN.
- **Um ponto muito distante puxa o centro**: retire os extremos antes, ou use k-medoids.
- **Ele sempre acha grupos**, mesmo em dados completamente aleatórios. Confira se fazem sentido para quem vai usá-los.
- **Categorias não têm meio**: a média de "azul" e "verde" não existe. Use k-modes.
- **Na prática, use uma biblioteca**: o `KMeans` do scikit-learn já usa k-means++. Olhe o número de tentativas, `n_init`.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Section 33.1 "Clustering", pp. 1005-1014](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
