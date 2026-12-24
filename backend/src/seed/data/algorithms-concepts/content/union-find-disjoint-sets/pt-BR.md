---
version: 1.1
updatedAt: 2026-12-24
title: "Union-Find: de Quick-Find a Tempo Quase Constante com Path Compression"
description: "Juntar grupos 100 mil vezes levou 4,4 segundos do jeito óbvio e 1,4 ms com union-find. Como saber se duas coisas estão ligadas, e as duas ideias pequenas que deixam quase todo caminho com 1 ou 2 passos."
---
## Objetivo

São 100 mil computadores. Cabos ligam os computadores dois a dois. Depois de cada cabo: estes dois já estão ligados, mesmo que passando por outros? Medido no Java 25, com 100 mil ligações aleatórias:

| Como | Tempo |
|---|---|
| Cada item guarda o número do seu grupo | 4.380 ms |
| Union-find | **1,4 ms** |

O **union-find** responde a dois pedidos: "estes dois estão no mesmo grupo?" e "junte os grupos destes dois". Nada mais. São cerca de 20 linhas.

Esta lição mostra como ele funciona, e as duas ideias que o deixam tão rápido.

## Casos de Uso

- Descobrir se uma nova ligação fecha um círculo, como na [árvore geradora mínima](minimum-spanning-trees).
- Juntar cadastros duplicados: mesmo e-mail, ou mesmo telefone, é a mesma pessoa.
- Regiões da mesma cor em uma imagem.

## Aprofundamento

### O jeito óbvio

Um array diz o grupo de cada item. Para saber se dois estão juntos, compare dois números: instantâneo. Mas, para juntar, é preciso percorrer **todos** os itens e mudar os de um dos grupos. Com 100 mil junções, são até 10 bilhões de passos.

### Cada grupo é uma árvore

Em vez de guardar o grupo, cada item guarda **um pai**. Quem é pai de si mesmo é o líder do grupo.

```mermaid
graph BT
  B["1"] --> A["0 (líder)"]
  C["2"] --> A
  D["3"] --> C
  F["5"] --> E["4 (líder)"]
```

- **Achar**: suba até o líder. Dois itens estão juntos se têm o mesmo líder.
- **Juntar**: um líder vira filho do outro. Uma única mudança.

### Duas ideias

Só isso não basta. Se as junções chegam em uma ordem ruim, a árvore vira uma linha, e subir fica lento: 100 mil junções levaram **8.250 ms**, pior que o jeito óbvio.

1. **O menor vai para baixo do maior.** Um item só desce um nível quando o seu grupo pelo menos dobra. Com 1 milhão de itens, isso pode acontecer no máximo 20 vezes.
2. **Encurte o caminho enquanto anda.** Ao subir, faça cada item apontar para o avô. A próxima busca é mais curta.

```java
static class UnionFind {
    final int[] parent, size;
    int groups;

    UnionFind(int n) {
        parent = new int[n];
        size = new int[n];
        groups = n;
        for (int i = 0; i < n; i++) { parent[i] = i; size[i] = 1; }
    }

    int find(int x) {
        while (parent[x] != x) {
            parent[x] = parent[parent[x]];   // shorten the path while walking
            x = parent[x];
        }
        return x;
    }

    boolean union(int a, int b) {
        int ra = find(a), rb = find(b);
        if (ra == rb) return false;          // already in the same group
        if (size[ra] < size[rb]) { int t = ra; ra = rb; rb = t; }
        parent[rb] = ra;                     // the smaller goes under the larger
        size[ra] += size[rb];
        groups--;
        return true;
    }
}
```

### Como os caminhos ficam curtos

Com 10 milhões de itens e 10 milhões de junções aleatórias, tudo levou 440 ms. No fim:

- o caminho médio tinha **1,2** passo;
- o mais longo, **5**.

Na teoria, o custo por operação não é constante, mas cresce tão devagar que não passa de 4 para qualquer número que caiba em um computador real.

### Um exemplo: fecha um círculo?

Percorra as ligações. Se `union(a, b)` devolve `false`, os dois já estavam ligados, então esta fecha um círculo. É todo o teste de que a árvore geradora mínima precisa.

E `groups` diz quantas partes separadas ainda existem. Quando chega a 1, tudo está ligado.

## Trade-offs

- **Ele não separa**: você pode juntar, mas não desfazer. Se ligações podem sumir, é preciso outra estrutura, ou montar de novo.
- **Ele diz se há um caminho, e não qual**: para o caminho, use a [busca em largura](breadth-first-search).
- **Se todas as ligações já são conhecidas**: uma única busca no grafo acha os grupos. O union-find é melhor quando elas chegam aos poucos.
- **Os itens precisam ser números de 0 a n - 1**: para nomes, use um `HashMap` que dê um número a cada um.
- **Não serve para várias threads**: até o `find` muda o array.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 1.5 "Case Study: Union-Find", pp. 216-231 — doc
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 19 "Data Structures for Disjoint Sets", Seções 19.1-19.4, pp. 520-533 — doc
- [Princeton Algorithms, 4th Ed. — Union-Find (companion site, with UF.java source)](https://algs4.cs.princeton.edu/15uf/) — doc
- [Disjoint-set data structure — Wikipedia](https://en.wikipedia.org/wiki/Disjoint-set_data_structure) — doc
