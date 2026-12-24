---
version: 1.1
updatedAt: 2026-12-24
title: "Programação Linear: Formulando Problemas e Duality"
description: "Uma oficina com 40 tábuas e 60 horas: quantas cadeiras e mesas dão mais lucro? Como escrever isso como um programa linear, por que a resposta está sempre em um canto, e quanto vale uma tábua a mais."
---
## Objetivo

Uma oficina tem 40 tábuas e 60 horas de trabalho:

| | Tábuas | Horas | Lucro |
|---|---|---|---|
| Cadeira | 1 | 3 | 30 |
| Mesa | 2 | 1 | 40 |

Quantas de cada uma ela deve fazer? Só mesas dá 20, e um lucro de 800. Só cadeiras dá 20, e 600. O melhor mistura: **16 cadeiras e 12 mesas, com lucro de 960**.

Isso é um **programa linear**: uma soma para maximizar, e limites que também são somas. Se você consegue escrever o seu problema assim, há programas prontos que o resolvem, mesmo com milhares de variáveis.

Esta lição mostra como escrever, e um bônus que a solução dá de graça: quanto vale cada recurso.

## Casos de Uso

- Produção, misturas e dietas com o menor custo.
- Transporte: de qual depósito mandar para cada loja.
- Distribuir máquinas ou dinheiro entre projetos.

## Aprofundamento

### Escrevendo o problema

Três perguntas:

1. **O que você decide?** `c` cadeiras e `m` mesas.
2. **O que você quer?** Maximizar `30c + 40m`.
3. **Quais são os limites?**
   - tábuas: `c + 2m ≤ 40`
   - horas: `3c + m ≤ 60`
   - nada negativo: `c ≥ 0`, `m ≥ 0`

Tudo precisa ser uma soma de variáveis, cada uma vezes um número fixo. `c × m` ou `c²` não são permitidos.

### A resposta está em um canto

Cada limite é uma reta que corta o plano. O que sobra é uma região com cantos:

| Canto (cadeiras, mesas) | Lucro |
|---|---|
| (0, 0) | 0 |
| (20, 0) | 600 |
| (0, 20) | 800 |
| **(16, 12)** | **960** |

Imagine uma régua andando na direção do maior lucro. A última coisa que ela toca na região é um canto, ou um lado inteiro, que também tem cantos.

Então, entre infinitos pontos, basta olhar os cantos. O [método simplex](simplex-tabular-method) anda de um para o outro, sempre melhorando.

### Quanto vale uma tábua a mais?

Resolvi de novo, mudando um limite por vez:

| Limites | Lucro | Diferença |
|---|---|---|
| 40 tábuas, 60 horas | 960 | |
| **41** tábuas, 60 horas | 978 | **+18** |
| 40 tábuas, **61** horas | 964 | **+4** |

Se alguém vende uma tábua por 10, compre: ela rende 18. Se uma hora extra custa 15, não vale a pena: ela rende 4.

Esses valores se chamam **preços-sombra** (shadow prices), e o solver já os dá prontos, sem resolver de novo. Eles valem para mudanças pequenas: com muito mais tábuas, outro limite passa a decidir.

### Dualidade: o outro lado do mesmo problema

Alguém quer **comprar** todos os seus recursos. Qual é o menor preço que você aceitaria? Para cada produto, os recursos que ele usa precisam valer pelo menos o lucro dele:

- cadeira: `1 × tábua + 3 × hora ≥ 30`
- mesa: `2 × tábua + 1 × hora ≥ 40`

Minimize `40 × tábua + 60 × hora`. A resposta: tábua 18, hora 4. O total é 40 × 18 + 60 × 4 = **960**.

O mesmo número, sempre. Qualquer preço válido dá um **teto** para o lucro. Quando os dois se encontram, está provado que não há nada melhor.

Isso também explica por que o [fluxo máximo é igual ao corte mínimo](max-flow-min-cut-ford-fulkerson): são os dois lados de um programa linear.

## Trade-offs

- **A resposta pode ser uma fração**: 2,3 caminhões não existem. Arredondar para baixo pode ser ruim: em um exemplo com limites `3x + 5y ≤ 17` e `2x + y ≤ 6`, e lucro `5x + 4y`, as frações (1,86 e 2,29) arredondadas para baixo dão 13. O melhor com números inteiros é 18. Use programação inteira, com [branch and bound](branch-and-bound).
- **Sem resposta**: os limites podem se contradizer. O solver diz "infeasible". Procure a última regra que você acrescentou.
- **Resposta infinita**: "unbounded" quer dizer que falta um limite.
- **Não escreva o solver**: use HiGHS, OR-Tools, ou `scipy.optimize.linprog`.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 29 "Linear Programming", Sections 29.1-29.3, pp. 853-876](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
