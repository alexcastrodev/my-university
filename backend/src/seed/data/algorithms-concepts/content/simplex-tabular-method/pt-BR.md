---
version: 1.1
updatedAt: 2026-12-24
title: "O Método Simplex: Resolvendo Programas Lineares por Pivoteamento"
description: "Um problema com 300 produtos e 300 limites resolvido em 17 ms, embora haja mais cantos que átomos no universo. O método simplex passo a passo, em três tabelas pequenas."
---
## Objetivo

Em um [programa linear](linear-programming-formulation-and-duality), a melhor resposta está em um canto. Mas quantos cantos existem? Com 300 produtos e 300 limites, podem ser mais de 10¹⁷⁰. Testar todos é impossível.

O **método simplex** começa em um canto e vai para um vizinho que seja melhor. Quando não há nenhum, terminou. Com problemas aleatórios, no Java 25:

| Produtos e limites | Tempo |
|---|---|
| 10 e 10 | 0,03 ms |
| 100 e 100 | 1,6 ms |
| 300 e 300 | **17 ms** |

Ele foi criado por George Dantzig em 1947, e ainda está nos solvers de hoje. Esta lição o faz à mão, com a oficina de cadeiras e mesas.

## Casos de Uso

- Entender o que um solver faz, e as mensagens dele.
- Ler os preços-sombra de uma solução.
- Estudar pesquisa operacional.

## Aprofundamento

### O problema

Maximize `30 × cadeiras + 40 × mesas`, com:

- tábuas: `cadeiras + 2 × mesas ≤ 40`
- horas: `3 × cadeiras + mesas ≤ 60`

Primeiro truque: transforme "no máximo" em "igual", somando o que **sobra**:

- `cadeiras + 2 × mesas + tábuas que sobram = 40`
- `3 × cadeiras + mesas + horas que sobram = 60`

### A primeira tabela

Comece sem fazer nada. Então sobram 40 tábuas e 60 horas, e o lucro é 0:

|  | cadeiras | mesas | tábuas que sobram | horas que sobram | total |
|---|---|---|---|---|---|
| tábuas que sobram | 1 | 2 | 1 | 0 | 40 |
| horas que sobram | 3 | 1 | 0 | 1 | 60 |
| lucro | -30 | -40 | 0 | 0 | 0 |

A última linha tem os lucros com o sinal trocado. Um número **negativo** ali diz: "fazer este ainda melhora".

### Quem entra, quem sai

**Entra**: cadeiras, com -30. (Mesas também serviria. O código pega a primeira que melhora.)

**Sai**: até onde dá para ir? Divida o total pelo número da coluna:

- tábuas: 40 / 1 = 40 cadeiras
- horas: 60 / 3 = **20** cadeiras

As horas acabam primeiro. Elas são o limite. Então cadeiras entra no lugar de "horas que sobram".

Agora arrume a tabela: divida a linha das horas por 3, e subtraia-a das outras até a coluna de cadeiras ter só aquele 1:

|  | cadeiras | mesas | tábuas que sobram | horas que sobram | total |
|---|---|---|---|---|---|
| tábuas que sobram | 0 | 5/3 | 1 | -1/3 | 20 |
| **cadeiras** | 1 | 1/3 | 0 | 1/3 | 20 |
| lucro | 0 | -30 | 0 | 10 | 600 |

20 cadeiras, 20 tábuas sobrando, e lucro de 600. Estamos em outro canto.

### Mais uma vez

Ainda há um negativo: mesas, com -30. Quem acaba primeiro?

- tábuas: 20 / (5/3) = **12**
- cadeiras: 20 / (1/3) = 60

Mesas entra no lugar de "tábuas que sobram":

|  | cadeiras | mesas | tábuas que sobram | horas que sobram | total |
|---|---|---|---|---|---|
| **mesas** | 0 | 1 | 3/5 | -1/5 | 12 |
| **cadeiras** | 1 | 0 | -1/5 | 2/5 | 16 |
| lucro | 0 | 0 | 18 | 4 | 960 |

Não há número negativo na última linha. Acabou: **12 mesas, 16 cadeiras, lucro 960**.

E olhe o 18 e o 4 na última linha. São os preços-sombra: quanto valem uma tábua a mais e uma hora a mais.

### O caminho

```mermaid
graph LR
  A["(0, 0) lucro 0"] --> B["(20, 0) lucro 600"]
  B --> C["(16, 12) lucro 960"]
```

### O código

```java
static double[] maximize(double[][] use, double[] limit, double[] profit) {   // limits are 0 or more
    int m = limit.length, n = profit.length;
    double[][] t = new double[m + 1][n + m + 1];
    int[] basic = new int[m];
    for (int i = 0; i < m; i++) {
        System.arraycopy(use[i], 0, t[i], 0, n);
        t[i][n + i] = 1;                                   // the leftover of this resource
        t[i][n + m] = limit[i];
        basic[i] = n + i;
    }
    for (int j = 0; j < n; j++) t[m][j] = -profit[j];
    while (true) {
        int in = 0;
        while (in < n + m && t[m][in] > -1e-9) in++;       // the first that still improves
        if (in == n + m) break;
        int out = -1;
        for (int i = 0; i < m; i++) {                      // which resource ends first?
            if (t[i][in] <= 1e-9) continue;
            double gap = out < 0 ? -1 : t[i][n + m] / t[i][in] - t[out][n + m] / t[out][in];
            if (gap < -1e-12 || (Math.abs(gap) <= 1e-12 && basic[i] < basic[out])) out = i;
        }
        if (out < 0) throw new ArithmeticException("no limit");
        pivot(t, out, in);
        basic[out] = in;
    }
    double[] answer = new double[n];
    for (int i = 0; i < m; i++) if (basic[i] < n) answer[basic[i]] = t[i][n + m];
    return answer;
}

static void pivot(double[][] t, int row, int col) {
    double by = t[row][col];
    for (int j = 0; j < t[row].length; j++) t[row][j] /= by;
    for (int i = 0; i < t.length; i++) {
        double times = t[i][col];
        if (i != row && times != 0)
            for (int j = 0; j < t[i].length; j++) t[i][j] -= times * t[row][j];
    }
}
```

Se nenhuma linha limita quem entra, o lucro pode crescer sem fim, e o código avisa.

### Ele pode andar em círculos

Às vezes um passo não melhora o lucro, e o método pode voltar à mesma tabela para sempre. A **regra de Bland** evita isso: escolha sempre a **primeira** coluna que melhora e, no empate, a linha de menor índice. É o que o código faz. É seguro, mas costuma levar mais passos que escolher a mais negativa.

## Trade-offs

- **O pior caso é exponencial**: existem problemas montados para que ele visite todos os cantos. Nos reais, isso quase nunca acontece.
- **A outra família**: os métodos de ponto interior passam pelo meio da região. Bons solvers têm os dois.
- **Se não fazer nada é proibido**, como em "pelo menos 10 cadeiras", é preciso achar antes um primeiro canto. Este código não faz isso.
- **`double` acumula erros**: por isso existe o `1e-9`. Solvers sérios cuidam muito mais disso.
- **Problemas reais grandes são quase só zeros**: os solvers guardam só o que não é zero.

## Documentation Links

- [Hamdy A. Taha — *Operations Research: An Introduction*, 8ª Edição (Pearson/Prentice Hall, 2007-2008)](https://www.pearson.com/en-us/subject-catalog/p/operations-research-an-introduction/P200000003221/9780137625727) — book
- [Simplex algorithm — Wikipedia](https://en.wikipedia.org/wiki/Simplex_algorithm) — doc
- [George Dantzig — Wikipedia](https://en.wikipedia.org/wiki/George_Dantzig) — doc
- [Bland's rule — Wikipedia](https://en.wikipedia.org/wiki/Bland%27s_rule) — doc
