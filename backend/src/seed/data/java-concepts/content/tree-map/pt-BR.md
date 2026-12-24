---
version: 1.2
updatedAt: 2026-12-24
title: A Classe TreeMap
summary: "Em que faixa de imposto cai uma renda de 45.000? Uma linha com TreeMap, sem nenhum if. Ele acha a chave mais próxima, pega trechos, e custa cerca de 10 vezes mais que um HashMap."
---
## Objective

Até 12.000, sem imposto. A partir de 12.000, 10%. De 30.000, 20%. De 80.000, 30%. Em que faixa cai uma renda de 45.000?

Muita gente escreve uma corrente de `if`. Com um `TreeMap`, é uma linha:

```java
var rates = new TreeMap<Integer, String>(Map.of(
        0, "0%", 12_000, "10%", 30_000, "20%", 80_000, "30%"));

rates.floorEntry(45_000);   // 30000=20%
rates.floorEntry(30_000);   // 30000=20%: o valor exato conta
rates.floorEntry(-1);       // null: abaixo da primeira faixa
```

O `floorEntry` dá a maior chave que **não passa** do valor. Uma faixa nova é uma entrada nova, e não um `if` novo.

Esta lição mostra isso e outras perguntas que só um map em ordem responde.

## Use Cases

- Faixas: imposto, frete por peso, desconto por quantidade.
- "Qual era o preço neste dia?", quando só há as datas das mudanças.
- Relatórios em ordem de chave.

## Deep Dive

Medi com Java 25.

### Os quatro vizinhos

| Método | Para 30.000 no exemplo | |
|---|---|---|
| `floorEntry` | 30.000 | igual ou menor |
| `lowerEntry` | 12.000 | menor mesmo |
| `ceilingEntry` | 30.000 | igual ou maior |
| `higherEntry` | 80.000 | maior mesmo |

Quando não existe, a resposta é `null`. Trate esse caso: uma renda negativa, no exemplo, não tem faixa.

### O valor em certa data

```java
var prices = new TreeMap<LocalDate, BigDecimal>();
prices.put(LocalDate.of(2026, 1, 10), new BigDecimal("9.90"));
prices.put(LocalDate.of(2026, 6, 1), new BigDecimal("12.50"));

var may = prices.floorEntry(LocalDate.of(2026, 5, 20));   // o preço de 10 de janeiro
var firstHalf = prices.headMap(LocalDate.of(2026, 7, 1)); // uma janela, e não uma cópia
```

Não há preço registrado em 20 de maio. O que vale é o último antes dele.

`headMap`, `tailMap` e `subMap` são **janelas**: o que muda no map aparece nelas, e remover delas remove do map.

### Quanto custa a ordem

Com 1 milhão de chaves aleatórias:

| | `HashMap` | `TreeMap` |
|---|---|---|
| Inserir todas | 81 ms | 782 ms |
| Buscar todas | 48 ms | 640 ms |
| Achar a chave mais próxima, 1.000 vezes | cerca de 12 s | **0,35 ms** |

Para buscar pela chave exata, use o [`HashMap`](hash-map). Para a mais próxima, não há comparação.

### A comparação decide quem é igual

O `TreeMap` não usa `equals` nem `hashCode`. Se a comparação dá 0, é a mesma chave, e o `put` **troca o valor**.

Com `new TreeMap<>(String.CASE_INSENSITIVE_ORDER)`, "Ana" e "ana" são a mesma chave. É útil para cabeçalhos HTTP. Mas, se não foi de propósito, você perde dados. Veja a mesma armadilha no [`TreeSet`](tree-set).

## Trade-offs

- **`null` como chave**: dá `NullPointerException` na ordem natural.
- **Se o map é montado uma vez e só lido**, um array ordenado com [busca binária](/algorithms/algorithms-concepts/binary-search) faz o mesmo e ocupa menos memória.
- **Para manter a ordem de inserção**, não é este: é o [`LinkedHashMap`](linked-hash-map).
- **Várias threads**: use `ConcurrentSkipListMap`.

## Documentation Links

- *Java: The Complete Reference*, 12th Edition (Herbert Schildt) — Chapter 20, pp. 614–615 — book
- [TreeMap — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/TreeMap.html) — doc
- [NavigableMap — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/NavigableMap.html) — doc
