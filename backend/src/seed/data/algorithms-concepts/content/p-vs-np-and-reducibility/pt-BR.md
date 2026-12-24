---
version: 1.1
updatedAt: 2026-12-24
title: "P vs. NP: Reconhecendo Quando um Problema É Provavelmente Difícil"
description: "Testar todas as rotas por 11 cidades levou 390 ms. Com 20 cidades, levaria cerca de 400 anos. Conferir uma rota pronta é imediato. O que P e NP querem dizer, e o que fazer quando o seu problema é um dos difíceis."
---
## Objetivo

Uma van de entregas precisa passar por todas as cidades e voltar. Qual é a rota mais curta? Testei todas, no Java 25:

| Cidades | Rotas | Tempo |
|---|---|---|
| 9 | 40.320 | 8 ms |
| 10 | 362.880 | 45 ms |
| 11 | 3.628.800 | 390 ms |
| 20 | 1,2 × 10¹⁷ | cerca de **400 anos**, pela conta |

Um computador mais rápido não resolve: um mil vezes mais rápido ganha só duas ou três cidades.

Ninguém conhece um algoritmo que seja sempre rápido para esse problema. Ninguém provou que ele não existe também. É a pergunta **P versus NP**, e vale um milhão de dólares.

Esta lição mostra o que isso quer dizer, e o que importa na prática: reconhecer esses problemas, e saber o que fazer.

## Casos de Uso

- Perceber, antes de perder semanas, que uma tarefa não tem solução rápida conhecida.
- Explicar ao time por que "o perfeito" não é possível, e o que é possível.

## Aprofundamento

### P: fácil de resolver

Problemas com um algoritmo cujo tempo cresce como n, n² ou n³. Ordenar, achar [o caminho mais curto](dijkstra-shortest-paths) e o [fluxo máximo](max-flow-min-cut-ford-fulkerson) estão em P.

### NP: fácil de conferir

Se alguém **dá** a resposta, você a confere rápido. "Existe uma rota com menos de 100 km?" Achar uma é difícil. Mas, dada uma rota, basta somar as distâncias.

NP não quer dizer "não polinomial". Tudo que está em P também está em NP: quem consegue resolver, consegue conferir.

A pergunta é a contrária: tudo que é fácil de **conferir** também é fácil de **resolver**? Quase todos acreditam que não. Ninguém provou.

### NP-completo: os mais difíceis de NP

Há um grupo de problemas com uma propriedade incrível: se **um** deles tiver um algoritmo rápido, **todos** os problemas de NP têm. São milhares, e em mais de 50 anos ninguém achou um rápido para nenhum deles.

### Redução: transformar um problema em outro

Para mostrar que o seu problema é difícil, mostre que **um problema difícil conhecido cabe dentro dele**. Se o seu tivesse uma solução rápida, o outro também teria.

A direção confunde muita gente:

- Problema difícil conhecido → o seu: prova que o seu é **difícil**.
- O seu → um problema fácil: **resolve** o seu.

Veja exemplos em [provas de NP-completude](np-completeness-proofs-and-problem-catalog).

### Mudanças pequenas, diferenças grandes

| Fácil | Difícil |
|---|---|
| Caminho mais curto entre dois lugares | Rota mais curta por todos eles |
| Caminho mais longo [sem ciclos](dag-shortest-paths) | Caminho mais longo em qualquer grafo |
| Mochila [com itens que podem ser cortados](knapsack-01-vs-fractional) | Sem cortar |
| Pares entre dois grupos | Trios |

Se o seu problema parece com os da direita, desconfie cedo.

### O que fazer então

"Difícil" fala do pior caso, de qualquer tamanho, com a resposta perfeita. Abra mão de um dos três:

1. **O tamanho é pequeno?** Use um algoritmo exato melhor. Com programação dinâmica, 18 cidades levaram 116 ms.
2. **Uma boa resposta basta?** Use uma heurística. Para 1.000 cidades, uma simples levou 81 ms, e a rota é no máximo 20% mais longa que a melhor possível.
3. **Você precisa de uma garantia?** Use um [algoritmo de aproximação](approximation-algorithms-vertex-cover).
4. **Você precisa da melhor?** Tente um solver, com [branch and bound](branch-and-bound). Casos reais costumam ser muito mais fáceis que o pior.

## Trade-offs

- **Não use "é NP-completo" como desculpa**: mochilas com 100 itens são resolvidas em menos de 1 ms.
- **P nem sempre é rápido**: n¹⁰ está em P, e não serve para nada.
- **Nem todo problema difícil é NP-completo**: para fatorar números grandes não se conhece um algoritmo rápido, mas ninguém mostrou que é NP-completo também.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, "Algorithms", 4th Edition (Addison-Wesley, 2011) — Chapter 6 "Context" — Intractability, pp. 911-919 — book
- Cormen, Leiserson, Rivest, Stein, "Introduction to Algorithms", 4th Edition (MIT Press, 2022) — Chapter 34 "NP-Completeness", Sections 34.1-34.3, pp. 1048-1071 — book
- [Clay Mathematics Institute — P vs NP Problem (Millennium Prize Problems)](https://www.claymath.org/millennium/p-vs-np/) — doc
