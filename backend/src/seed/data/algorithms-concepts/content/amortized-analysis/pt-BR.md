---
version: 1.1
updatedAt: 2026-12-24
title: "Análise Amortizada: Métodos Agregado, Contábil e Potencial"
description: "Adicionar a um ArrayList levou 4 ns em média, e um dos 10 milhões levou 19 ms. Por que crescer por uma porcentagem é barato, por que crescer um valor fixo copia 200 vezes mais, e quando a média não basta."
---
## Objetivo

Adicionei 10 milhões de itens a um `ArrayList`, em Java 25:

| | Tempo |
|---|---|
| Média de cada `add` | **4 ns** |
| O `add` mais lento | **19 ms** |

Um deles foi quase 5 milhões de vezes mais lento que a média. Esse achou o array cheio, e precisou criar um maior e copiar tudo. (Pausas do coletor de lixo também podem estar nesse número.)

Então, o `add` é rápido ou lento? A **análise amortizada** responde: some uma sequência inteira de operações, e divida. Se as caras são raras o bastante, cada uma custa pouco, **com garantia**.

## Casos de Uso

- Entender por que `ArrayList`, `StringBuilder` e `HashMap` são rápidos embora copiem tudo às vezes.
- Escolher quanto uma estrutura sua deve crescer.
- Saber quando a média engana: jogos, bolsa, qualquer coisa com prazo em cada operação.

## Aprofundamento

### Um Array Que Cresce

```java
class Numbers {
    private int[] items = new int[10];
    private int size;

    void add(int value) {
        if (size == items.length) items = Arrays.copyOf(items, size * 2);
        items[size++] = value;
    }
}
```

O que importa é quanto ele cresce. Contei as cópias para chegar a 1 milhão de itens:

| Ao encher | Cópias por item | Vezes que cresceu |
|---|---|---|
| O dobro (`× 2`) | **1,3** | 17 |
| 50% a mais (`× 1,5`, o `ArrayList`) | 2,4 | 29 |
| 1.000 a mais | **499,5** | 1.000 |

Crescer por uma **porcentagem** dá um custo constante, para qualquer tamanho. Crescer por um **valor fixo** vira quadrático: com 10 milhões, seriam 5.000 cópias por item.

### Por Que Funciona

Pense em uma moeda guardada para depois. Cada `add` paga 3: uma para gravar o item, e duas guardadas. Quando um array de 8 enche, os últimos 4 que entraram guardaram 8 moedas, e é exatamente o preço de copiar 8.

```mermaid
flowchart LR
    A["add: paga 3"] --> B["1 para gravar"]
    A --> C["2 guardadas"]
    C --> D["array cheio: a poupança paga a cópia"]
```

A poupança nunca fica negativa, então a média nunca passa de 3. Isso se chama **método contábil**. Há outros dois com o mesmo resultado: somar tudo (*agregado*), e medir a "energia" guardada na estrutura (*potencial*).

### Não É Sorte

| | Diz |
|---|---|
| **Caso médio** | "com dados normais, costuma ser rápido" |
| **Amortizado** | "qualquer sequência de n operações custa no máximo isto" |

O primeiro depende dos dados, e pode ser quebrado por quem os escolhe. O segundo é uma garantia. O quicksort é do primeiro tipo, e o `ArrayList.add`, do segundo.

### Onde Você Já Usa

- **`StringBuilder`**: dobra. Usar `texto += pedaco` em um laço é crescer um valor fixo, e vira quadrático.
- **`HashMap`**: dobra em 75%, e redistribui tudo.
- **Uma fila com duas pilhas**: cada item muda de pilha uma vez só.
- **[Union-Find](union-find-disjoint-sets)**: cada busca encurta o caminho das próximas.

### Cuidado com a Volta

Se ele dobra ao encher e cai pela metade ao chegar à metade, adicionar e remover um item no limite copia tudo **toda vez**. Encolha só com um quarto de uso. O `ArrayList` resolve nunca encolhendo sozinho.

## Trade-offs

- **Crescer mais** copia menos e desperdiça mais memória: ao dobrar, até metade pode estar vazia.
- **Se você sabe o tamanho, diga**: `new ArrayList<>(n)` evita todas as cópias.
- **A média não ajuda quem pegou o momento ruim.** Se cada operação tem um prazo, use uma estrutura que espalhe o trabalho, como faz o Redis: ele muda a tabela hash aos poucos.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 16 "Amortized Analysis," Seções 16.1–16.3, pp. 447–459 — book
- [Oracle Java SE Documentation — ArrayList](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/ArrayList.html) — doc
