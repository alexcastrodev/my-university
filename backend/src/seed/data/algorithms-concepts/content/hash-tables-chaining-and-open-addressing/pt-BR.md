---
version: 1.1
updatedAt: 2026-12-24
title: "Hash Tables: Chaining, Open Addressing e Fator de Carga"
description: "32 mil chaves com o mesmo hash levaram 1.042 ms para entrar, e chaves normais, 0,2 ms. Como uma chave vira uma posição, o que fazer quando duas querem a mesma, e por que 95% cheia é um desastre."
---
## Objetivo

Pus 32.768 textos em uma tabela hash simples:

| Chaves | Minha tabela | `HashMap` |
|---|---|---|
| Normais | 0,2 ms | 0,5 ms |
| Todas com o **mesmo hash** | **1.042 ms** | 4,0 ms |

Uma **tabela hash** calcula a posição a partir da própria chave, então não procura: vai direto. É a estrutura mais rápida para responder "qual é o valor desta chave?". E depende completamente de as chaves se espalharem.

## Casos de Uso

- `HashMap`, `HashSet`, objetos em JavaScript, dicionários em Python.
- Contar, tirar repetidos, agrupar.
- Juntar duas listas sem dois laços, um dentro do outro.
- Bancos de dados: *hash join*, e índices hash.

## Aprofundamento

### Da Chave à Posição

`"ana".hashCode()` dá um número, e o resto da divisão pelo tamanho da tabela dá uma posição. O `& 0x7fffffff` tira o sinal, porque o resto de um número negativo seria negativo.

Há infinitos textos e poucas posições, então duas chaves **vão** querer a mesma. Isso é uma **colisão**, e é normal: com 23 pessoas, já há 50% de chance de duas fazerem aniversário no mesmo dia.

### Primeira Solução: uma Lista em Cada Posição

```java
class SmallMap<K, V> {
    private static class Entry<K, V> {
        final K key;
        V value;
        final Entry<K, V> next;

        Entry(K key, V value, Entry<K, V> next) {
            this.key = key;
            this.value = value;
            this.next = next;
        }
    }

    @SuppressWarnings("unchecked")
    private final Entry<K, V>[] slots = new Entry[1024];

    private int slot(K key) {
        return (key.hashCode() & 0x7fffffff) % slots.length;
    }

    V get(K key) {
        for (var e = slots[slot(key)]; e != null; e = e.next)
            if (e.key.equals(key)) return e.value;
        return null;
    }

    void put(K key, V value) {
        int i = slot(key);
        for (var e = slots[i]; e != null; e = e.next)
            if (e.key.equals(key)) { e.value = value; return; }
        slots[i] = new Entry<>(key, value, slots[i]);
    }
}
```

```mermaid
flowchart LR
    A["posição 0"] --> B["ana: 7"]
    C["posição 1"] --> D["bia: 3"] --> E["leo: 9"]
    F["posição 2: vazia"]
```

Compare com **`equals`**, e não só o hash: duas chaves diferentes podem ter o mesmo hash. Esta tem tamanho fixo, para ser curta. Uma de verdade cresce.

### Segunda Solução: a Próxima Posição Livre

Sem listas: se o lugar está ocupado, tente o seguinte. Usa menos memória, e vizinhos são rápidos de ler. Medi quantas posições ela olha, com 1 milhão:

| Quanto está cheia | Acha uma que existe | Descobre que não existe |
|---|---|---|
| 50% | 1,5 | 2,5 |
| 75% | 2,5 | 8,5 |
| 87,5% | 4,5 | 32,7 |
| 95% | 10,5 | **189,5** |

As ocupadas formam blocos, e os blocos se juntam. Até 75%, tudo bem. Depois disso, é um precipício. É por isso que essas tabelas crescem cedo.

E remover é delicado: se você simplesmente esvazia a posição, quem passou por ela se perde. Ou deixe uma marca de "removido", ou recoloque os seguintes.

### Crescer

O `HashMap` do Java dobra em 75% e redistribui tudo. É caro e raro: veja [análise amortizada](amortized-analysis). Se você sabe que serão 1 milhão, use `HashMap.newHashMap(1_000_000)`.

### O Ataque

`"Aa"` e `"BB"` têm o mesmo `hashCode()` em Java. Combinando os dois, é fácil criar milhares de textos com o mesmo hash. Quem os manda como campos de um formulário faz o servidor trabalhar por segundos com um pedido.

O `HashMap` se defende: com mais de 8 na mesma posição, ele troca a lista por uma árvore. Por isso levou 4 ms. Outras linguagens misturam no hash um número secreto, sorteado no início. De qualquer jeito, limite o número de campos em um pedido.

### Duas Regras para as Suas Chaves

1. **`equals` e `hashCode` juntos.** Iguais precisam do mesmo hash. Um `record` faz para você.
2. **Não mude uma chave que já está dentro.** Pus um objeto em um `HashSet`, mudei um campo usado no hash e perguntei: `contains` devolveu `false`, com o objeto lá dentro, e `size()` igual a 1.

## Trade-offs

- **Sem ordem**: "o próximo depois deste" ou "de A a C" precisa de um `TreeMap`.
- **Listas**: toleram estar cheias, e usam mais memória. **Próxima posição**: compacta e rápida, e precisa de espaço livre.
- **Constante em média**, e não sempre. O pior caso existe, e pode ser provocado.

## Documentation Links

- [Robert Sedgewick, Kevin Wayne, *Algorithms*, 4ª Edição (Addison-Wesley, 2011) — Seção 3.4 "Hash Tables," pp. 458-483](https://algs4.cs.princeton.edu/34hash/) — doc
- [Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4ª Edição (MIT Press, 2022) — Capítulo 11 "Hash Tables," Seções 11.1-11.4, pp. 272-299](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — doc
- [Object.hashCode() — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Object.html#hashCode()) — doc
- [Hash table — Wikipedia](https://en.wikipedia.org/wiki/Hash_table) — doc
