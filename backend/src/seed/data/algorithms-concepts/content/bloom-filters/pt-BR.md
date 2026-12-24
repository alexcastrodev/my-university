---
version: 1.1
updatedAt: 2026-12-24
title: "Bloom Filters: Pertencimento Probabilístico a Conjuntos"
description: "Um milhão de e-mails ocupou 107 MB em um HashSet e 1,2 MB em um Bloom filter, que errou 1% das respostas, e sempre para o mesmo lado. Como funciona, como escolher o tamanho, e o que acontece quando ele enche demais."
---
## Objetivo

Este e-mail já está cadastrado? Com 1 milhão de e-mails, no Java 25:

| Como | Memória | Respostas erradas |
|---|---|---|
| `HashSet<String>` | 107 MB | nenhuma |
| Bloom filter | **1,2 MB** | 1% |

Ele usa quase 90 vezes menos memória porque **não guarda os e-mails**. Em troca, às vezes erra. Mas só para um lado:

- "**Não**" é sempre verdade.
- "**Sim**" quer dizer "provavelmente".

Esta lição mostra como isso é possível, como escolher o tamanho, e os erros a evitar.

## Casos de Uso

- Evitar uma ida ao disco ou à rede: se o filtro diz não, nem é preciso ir. Bancos como Cassandra e RocksDB têm um para cada arquivo.
- Conferir se uma senha está em uma lista de senhas vazadas, antes de perguntar à lista completa.
- Não mostrar o mesmo artigo duas vezes: deixar de mostrar um por engano é aceitável.

## Aprofundamento

### Bits e hashes

Existe um array de bits, todos em 0, e algumas funções de hash. Cada função transforma um texto em uma posição.

- **Adicionar**: calcule as posições e ponha esses bits em 1.
- **Perguntar**: calcule as mesmas posições. Se **alguma** estiver em 0, ele nunca foi adicionado. Se todas estiverem em 1, provavelmente foi.

Exemplo com 3 posições por item:

| Operação | Posições | Resultado |
|---|---|---|
| Adicionar `ana` | 2, 5, 11 | esses bits viram 1 |
| Adicionar `bia` | 4, 8, 11 | esses bits viram 1 |
| Perguntar `caio` | 5, 9, 11 | o 9 está em 0: **com certeza não** |
| Perguntar `davi` | 2, 4, 8 | todos em 1: "provavelmente". É um erro |

Ninguém adicionou `davi`. Os bits dele foram ligados por outros. E um item real nunca recebe um "não": os bits dele foram ligados, e nada os desliga.

### O código

```java
static class BloomFilter {
    final long[] bits;
    final long size;
    final int hashes;

    BloomFilter(int items, double errorRate) {
        size = (long) Math.ceil(-items * Math.log(errorRate) / (Math.log(2) * Math.log(2)));
        hashes = Math.max(1, (int) Math.round((double) size / items * Math.log(2)));
        bits = new long[(int) ((size + 63) / 64)];
    }

    void add(String key) {
        long h1 = hash(key, 17), h2 = hash(key, 31);
        for (int i = 0; i < hashes; i++) {
            long bit = Math.floorMod(h1 + i * h2, size);
            bits[(int) (bit >>> 6)] |= 1L << bit;
        }
    }

    boolean mightContain(String key) {
        long h1 = hash(key, 17), h2 = hash(key, 31);
        for (int i = 0; i < hashes; i++) {
            long bit = Math.floorMod(h1 + i * h2, size);
            if ((bits[(int) (bit >>> 6)] & 1L << bit) == 0) return false;   // for sure
        }
        return true;   // probably
    }

    static long hash(String key, long seed) {
        long h = seed;
        for (int i = 0; i < key.length(); i++) h = (h ^ key.charAt(i)) * 0x100000001b3L;
        h ^= h >>> 32;
        h *= 0x9E3779B97F4A7C15L;
        return h ^ h >>> 29;
    }
}
```

Não são precisas 7 funções de hash diferentes. Bastam duas, combinadas: `h1 + i × h2`. É um resultado conhecido de Kirsch e Mitzenmacher.

O Java não tem um Bloom filter na sua biblioteca. Em um projeto real, use o do Guava, que foi muito mais testado que este.

### Escolher o tamanho

Você escolhe o erro, e o tamanho sai dele. Não depende do comprimento dos textos. Medido com 1 milhão de itens, e 1 milhão de perguntas sobre textos que não estavam lá:

| Erro desejado | Memória | Hashes | Erro medido | Disse "não" por engano |
|---|---|---|---|---|
| 10% | 0,6 MB | 3 | 10,08% | 0 |
| 1% | 1,2 MB | 7 | 1,00% | 0 |
| 0,1% | 1,8 MB | 10 | 0,10% | 0 |

Cada 10 vezes menos erro custa só 0,6 MB a mais. São cerca de 4,8 bits por item.

### Quando enche demais

O filtro não cresce. Com o filtro feito para 1 milhão e 1% de erro:

| Itens adicionados | Erro medido |
|---|---|
| 1 milhão | 1% |
| 2 milhões | **15,7%** |
| 4 milhões | **67,8%** |

Não há exceção nem aviso. Ele simplesmente começa a dizer "sim" para quase tudo, e deixa de ser útil. Conte quantos você adicionou, e crie um maior antes do limite.

## Trade-offs

- **Ele não remove**: desligar um bit poderia apagar outro item. Um filtro com contadores, com um contador pequeno no lugar de cada bit, permite isso, e usa mais memória.
- **Ele não lista**: você não consegue recuperar o que foi adicionado.
- **"Sim" precisa de uma segunda conferência**: se errar é grave, confirme na fonte. O filtro só evita a maior parte das idas.
- **Se cabe na memória, use um `HashSet`**: é exato e simples.

## Documentation Links

- [Burton H. Bloom, "Space/Time Trade-offs in Hash Coding with Allowable Errors," Communications of the ACM, Vol. 13, No. 7 (1970), pp. 422-426](https://dl.acm.org/doi/10.1145/362686.362692) — paper
- [Adam Kirsch, Michael Mitzenmacher, "Less Hashing, Same Performance: Building a Better Bloom Filter," ESA 2006](https://link.springer.com/chapter/10.1007/11841036_42) — paper
- [Bloom filter — Wikipedia](https://en.wikipedia.org/wiki/Bloom_filter) — doc
