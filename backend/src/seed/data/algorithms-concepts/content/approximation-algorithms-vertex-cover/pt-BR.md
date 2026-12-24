---
version: 1.1
updatedAt: 2026-12-24
title: "Algoritmos de Aproximação: Vertex Cover e TSP"
description: "Um algoritmo de 5 linhas distribui câmeras que vigiam 5 milhões de corredores em 387 ms, e nunca usa mais que o dobro do mínimo. Como garantir uma resposta próxima da melhor, sem saber qual é a melhor."
---
## Objetivo

Cada corredor liga dois lugares. Você quer pôr câmeras nos lugares, de modo que **todo** corredor tenha uma câmera em uma das pontas. Qual é o menor número de câmeras?

É a **cobertura de vértices**, um dos [problemas difíceis](p-vs-np-and-reducibility). Mas, se você aceita até o **dobro** do mínimo, 5 linhas bastam. Com 1 milhão de lugares e 5 milhões de corredores, levou 387 ms no Java 25.

Uma heurística diz "costuma funcionar bem". Um **algoritmo de aproximação** diz "**nunca** é pior que isto", e prova. Esta lição mostra como isso é possível, mesmo sem saber a melhor resposta.

## Casos de Uso

- Escolher onde pôr monitores em uma rede, para ver todas as ligações.
- Qualquer problema difícil em que você precisa prometer um limite.

## Aprofundamento

### O algoritmo

Pegue um corredor que ninguém vigia. Ponha câmeras nas **duas** pontas. Repita.

```java
record Link(int a, int b) {}

static Set<Integer> cover(List<Link> links) {
    var chosen = new HashSet<Integer>();
    for (Link link : links)
        if (!chosen.contains(link.a()) && !chosen.contains(link.b())) {
            chosen.add(link.a());                  // take both ends
            chosen.add(link.b());
        }
    return chosen;
}
```

Parece desperdício pôr duas. É esse desperdício que permite a prova.

### Por que nunca passa do dobro

Olhe os corredores em que ele pôs as duas câmeras. Nenhum divide uma ponta com outro, porque ele só escolheu corredores sem nenhuma câmera.

Então a melhor solução **também** precisa de pelo menos uma câmera em cada um desses corredores, e são todas diferentes. Se são 10 corredores, a melhor usa pelo menos 10. Nós usamos 20.

Esse é o truque: não sabemos a melhor, mas sabemos algo **menor ou igual** a ela. E nos comparamos com isso.

### O que parece melhor pode não ser

Parece mais esperto pôr a câmera no lugar com mais corredores. A média de 200 redes pequenas, com 16 lugares e 24 corredores:

| Como | Câmeras |
|---|---|
| As duas pontas (com garantia) | 11,91 |
| O lugar com mais corredores | **7,69** |
| O melhor possível | 7,42 |

Na média, é muito melhor. Mas ele **não** tem a garantia do dobro: existem redes montadas de modo que o erro cresce com o tamanho.

Na prática, rode os dois, e fique com o menor. Você tem a boa média, e a garantia.

### Outro exemplo: a rota mais curta

Para a rota por todas as cidades, se o caminho direto nunca é mais longo que um desvio:

1. Faça a [árvore geradora mínima](minimum-spanning-trees).
2. Percorra a árvore, pulando as cidades já visitadas.

A melhor rota, sem uma das ligações, é uma árvore. Então ela é pelo menos tão longa quanto a árvore mínima. E percorrer a árvore inteira passa duas vezes por cada ligação. Resultado: **no máximo o dobro**.

Em 30 testes com 13 cidades, comparando com a melhor rota:

| Como | Em média | Garantia |
|---|---|---|
| Pela árvore | 20% mais longa | no máximo o dobro |
| Sempre à cidade mais próxima | 11% mais longa | nenhum limite fixo |
| A mais próxima, e depois desfazendo cruzamentos | **1,1% mais longa** | nenhum limite fixo |

De novo: o que tem garantia não é o melhor na média.

## Trade-offs

- **A garantia é sobre o pior caso**: não escolha só por ela. Meça com os seus dados.
- **Alguns problemas não aceitam nenhuma**: se um desvio pode ser mais curto que o caminho direto, nenhum algoritmo rápido garante algum limite para a rota, a não ser que P = NP.
- **Pesos mudam o problema**: se cada câmera tem um preço diferente, este algoritmo perde a garantia. Veja o [arredondamento](set-covering-and-lp-rounding).
- **Casos pequenos**: com algumas dezenas de lugares, um solver dá a resposta exata.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein — Introduction to Algorithms, 4th Edition, Chapter 35 "Approximation Algorithms", Sections 35.1-35.2, pp. 1106-1114](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
