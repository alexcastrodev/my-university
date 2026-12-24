---
version: 1.1
updatedAt: 2026-12-24
title: "B-Trees: Balanceamento Pensado Para Disco, Não Para Memória"
description: "Em 10 milhões de linhas do PostgreSQL, o índice achou uma lendo 3 das suas 27 mil páginas. Sem ele, foram lidas 54 mil. Como uma árvore com centenas de chaves por nó fica tão baixa."
---
## Objetivo

Você procura uma linha entre 10 milhões. Medi no PostgreSQL 18:

| Como | Páginas de 8 KB lidas | Tempo |
|---|---|---|
| Sem índice | 54.055 | 228 ms |
| Com índice | **4** | menos de 0,1 ms |

Dessas 4, 3 são do índice e 1 é da tabela. E o índice tem 27.422 páginas. Como ele acha a certa olhando só 3?

A resposta é a **B-tree**, a estrutura por trás de quase todo índice de banco de dados. Ela foi feita para um fato simples: ler do disco é lento, e vem em blocos. Então cada bloco precisa ser aproveitado ao máximo.

## Casos de Uso

- Índices de bancos de dados: PostgreSQL, MySQL, Oracle, SQL Server.
- Sistemas de arquivos: NTFS, APFS, Btrfs.
- Achar por valor, por intervalo (`BETWEEN`), e já em ordem (`ORDER BY`).

## Aprofundamento

### Poucos níveis

Uma [árvore binária](binary-search-trees) tem 1 chave por nó, e 2 caminhos. Com 1 milhão de chaves, você desce cerca de 20 níveis. Se cada um é uma leitura de disco, são 20 leituras.

Ponha muitas chaves em cada nó, e a árvore fica baixa. Com 1 milhão de chaves aleatórias, no Java 25:

| Chaves por nó, no máximo | Níveis | Nós |
|---|---|---|
| 2 | 16 | 745.469 |
| 10 | 7 | 146.114 |
| 100 | 4 | 14.491 |
| 300 | **3** | 4.669 |

No índice do PostgreSQL, cada página folha tinha cerca de 367 chaves. Com 3 níveis, isso dá dezenas de milhões de linhas. Um nível a mais dá bilhões.

E as páginas do topo estão quase sempre na memória, porque todos passam por elas.

### Como ela procura

Dentro de um nó, as chaves estão em ordem. Uma [busca binária](binary-search) diz entre quais duas chaves está a sua, e isso dá **o único** filho em que ela pode estar. Um nó por nível, e pronto.

### Como ela cresce

A árvore não cresce embaixo. Quando um nó enche, ele se divide em dois, e a chave do meio **sobe** para o pai. Se o pai enche, também se divide. Se isso chega ao topo, aparece um novo topo.

Por isso todas as folhas estão sempre na **mesma profundidade**, sem nenhuma rotação. Com no máximo 3 chaves por nó:

```viz
type: btree
node a keys=10 | Insira 10. Um nó, uma chave.
node a keys=10,20 | Insira 20. Cabe.
node a keys=10,20,30 | Insira 30. Agora está cheio: 3 chaves.
remove a | Insira 40. Seriam 4 chaves. Ele se divide.
node r keys=30 | A chave 30 sobe, e vira um novo topo.
node a keys=10,20 parent=r index=0 | As menores ficam à esquerda.
node b keys=40 parent=r index=1 | As maiores, à direita.
node b keys=40,50 parent=r index=1 | Insira 50. É maior que 30: direita.
node b keys=40,50,60 parent=r index=1 | Insira 60. Direita de novo. Cheio.
remove b | Insira 70. O nó da direita se divide.
node r keys=30,60 | A chave 60 sobe. O topo ainda tem espaço, então a altura não muda.
node b keys=40,50 parent=r index=1 | Entre 30 e 60.
node c keys=70 parent=r index=2 | Maiores que 60.
node b keys=35,40,50 parent=r index=1 | Insira 35. Entre 30 e 60: o nó do meio.
```

### O código

```java
class BTree {
    private record Split(int key, Node right) {}
    private static class Node {
        final List<Integer> keys = new ArrayList<>();
        final List<Node> children = new ArrayList<>();      // empty in a leaf
    }
    private final int max;                                  // the most keys in a node
    private Node root = new Node();

    BTree(int max) { this.max = max; }

    boolean contains(int key) {
        for (Node now = root; ; ) {
            int i = Collections.binarySearch(now.keys, key);
            if (i >= 0) return true;
            if (now.children.isEmpty()) return false;
            now = now.children.get(-i - 1);                 // the only child where it can be
        }
    }

    void add(int key) {
        Split split = add(root, key);
        if (split == null) return;
        Node top = new Node();                              // the tree grows at the top
        top.keys.add(split.key());
        top.children.addAll(List.of(root, split.right()));
        root = top;
    }

    private Split add(Node now, int key) {
        int i = Collections.binarySearch(now.keys, key);
        if (i >= 0) return null;
        i = -i - 1;
        if (now.children.isEmpty()) now.keys.add(i, key);
        else {
            Split below = add(now.children.get(i), key);
            if (below != null) { now.keys.add(i, below.key()); now.children.add(i + 1, below.right()); }
        }
        if (now.keys.size() <= max) return null;

        int middle = now.keys.size() / 2;                   // full: the middle key goes up
        Node right = new Node();
        int up = now.keys.get(middle);
        right.keys.addAll(now.keys.subList(middle + 1, now.keys.size()));
        now.keys.subList(middle, now.keys.size()).clear();
        if (!now.children.isEmpty()) {
            right.children.addAll(now.children.subList(middle + 1, now.children.size()));
            now.children.subList(middle + 1, now.children.size()).clear();
        }
        return new Split(up, right);
    }
}
```

### A ordem de inserção importa

Inseri 2 milhões de linhas com um UUID como chave, no PostgreSQL 18:

| Chave | Tempo | Tamanho do índice |
|---|---|---|
| `uuidv4()`, aleatória | 4,5 s | 78 MB |
| `uuidv7()`, em ordem de tempo | **2,3 s** | **60 MB** |

Uma chave aleatória cai em qualquer página. Páginas cheias se dividem ao meio, e sobram buracos. Uma chave em ordem vai sempre para a última página, e o PostgreSQL a enche quase até o fim.

### B-tree e B+tree

Os bancos usam uma variação, a **B+tree**: todas as chaves estão nas folhas, e as folhas são ligadas em fila. Para ler um intervalo, ache o começo e siga a fila, sem subir de novo.

## Trade-offs

- **Cada índice deixa a escrita mais lenta**: cada `INSERT` atualiza todos os índices da tabela.
- **A ordem das colunas**: um índice em `(cidade, nome)` ajuda a procurar por cidade, e quase não ajuda a procurar só por nome.
- **Muitas escritas**: as árvores LSM, como no Cassandra e no RocksDB, escrevem mais rápido, e pagam por isso na leitura.
- **Na memória, em Java**: use o `TreeMap`. A B-tree foi pensada para blocos, embora também aproveite bem o cache do processador.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 18 "B-Trees", Seções 18.1-18.3, pp. 501-516 — book
- [PostgreSQL Documentation — Index Types (B-Tree)](https://www.postgresql.org/docs/current/indexes-types.html) — doc
- [MySQL 8.4 Reference Manual — Comparison of B-Tree and Hash Indexes](https://dev.mysql.com/doc/refman/8.4/en/index-btree-hash.html) — doc
