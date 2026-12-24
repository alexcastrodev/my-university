---
version: 1.1
updatedAt: 2026-12-24
title: "Algoritmos Online: Razão Competitiva, Move-to-Front e Caching"
description: "Com 100 espaços e 101 itens em rodízio, um cache LRU acertou 0%. Sorteando, 98%. No uso comum, o LRU ganha. Como decidir sem conhecer o futuro, e como medir a que distância você está do melhor."
---
## Objetivo

O cache está cheio, e chega um item novo. Qual você joga fora? A resposta perfeita seria "o que vai demorar mais para ser usado de novo". Mas ninguém conhece o futuro.

Um algoritmo que decide sem saber o que vem depois se chama **online**. Testei cinco regras no Java 25, com 1 milhão de pedidos e 100 espaços. A porcentagem de acertos:

| Regra: jogue fora | Alguns muito populares | A popularidade muda | 101 itens em rodízio |
|---|---|---|---|
| O usado há mais tempo (LRU) | 39,1 | **39,1** | **0,0** |
| O menos usado (LFU) | **46,2** | 7,7 | 98,0 |
| O mais antigo (FIFO) | 34,3 | 34,3 | 0,0 |
| Qualquer um, por sorteio | 34,3 | 34,3 | 98,0 |
| Conhecendo o futuro | 58,2 | 58,1 | 99,0 |

Nenhuma regra ganha todas. Esta lição mostra por quê, e como avaliar uma decisão tomada no escuro.

## Casos de Uso

- Escolher a política de um cache: Redis, Caffeine, CDN.
- Decidir quando desligar uma máquina parada.
- Alugar ou comprar, reservar ou pagar pelo uso.

## Aprofundamento

### Alugar ou comprar

Esquiar custa 50 por dia para alugar, ou 500 para comprar. Você não sabe quantos dias vai esquiar.

- Comprar no primeiro dia: se você desistir amanhã, pagou 10 vezes mais que o necessário.
- Alugar sempre: em 100 dias, você pagou 5.000 em vez de 500.

A regra que protege: **alugue até quase gastar o preço da compra, e então compre**. Em 9 dias você paga 450. No 10º, compra: 950 no total. Quem conhecesse o futuro pagaria 500.

Você nunca paga mais que o **dobro** do melhor, aconteça o que acontecer. Esse número é a **razão competitiva**.

É a mesma decisão de manter uma conexão parada aberta ou fechá-la: espere um tempo que custe o mesmo que abrir outra.

### Por que o LRU acertou 0%

São 101 itens em rodízio, e só cabem 100. Quando chega o item 101, o LRU joga fora o usado há mais tempo, o item 1. E qual vem a seguir? O item 1.

Ele sempre joga fora exatamente o que está prestes a ser usado. É o caso de um programa que lê muitas vezes um arquivo um pouco maior que o cache.

Pode-se provar que **toda** regra fixa tem uma sequência assim. O sorteio escapa, porque ninguém consegue preparar a sequência ruim sem conhecer o sorteio.

### Por que o LFU acertou 7,7%

Ele conta usos. Quando os populares mudam, os antigos têm milhares de pontos, e ocupam o cache sem serem usados. Os novos nunca acumulam o bastante.

Por isso versões reais **esquecem**: o Redis diminui o contador com o tempo.

### Então o LRU é bom ou ruim?

A teoria do pior caso diz que é péssimo. A prática diz que é bom. As duas estão certas.

Uma comparação mais justa: o LRU com o **dobro** do espaço erra no máximo duas vezes mais que o perfeito com a metade. Ou seja, não conhecer o futuro custa, no pior caso, um pouco mais de memória.

Caches modernos misturam: o Caffeine usa recência para itens novos e frequência para os que ficam. Em Java, comece por ele.

### Mais memória pode ser pior

Com FIFO e os pedidos 1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5:

| Espaços | Erros com FIFO | Erros com LRU |
|---|---|---|
| 3 | 9 | 10 |
| 4 | **10** | 8 |

O FIFO piorou com mais espaço. É a anomalia de Belady. Com o LRU, isso nunca acontece.

## Trade-offs

- **Teste com os seus pedidos**: grave um dia de chaves, e simule. São cerca de 20 linhas por regra.
- **O tamanho importa mais que a regra**: no primeiro teste, com 1.000 espaços, o LRU foi de 39,1% para 67,5%.
- **Compare com o perfeito**: se você está em 39% e o perfeito dá 58%, não adianta buscar 90%. Só mais memória ajuda.
- **Tamanho e custo**: estas regras tratam todos os itens como iguais. Se um ocupa 10 MB, ou leva 5 segundos para refazer, isso precisa entrar na conta.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 27 "Online Algorithms", Sections 27.1-27.3, pp. 792-815](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Section 27.3 "Online caching" (deterministic bounds, RANDOMIZED-MARKING), pp. 802-814](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
