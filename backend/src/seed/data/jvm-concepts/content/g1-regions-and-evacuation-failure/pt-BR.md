---
version: 1.1
updatedAt: 2026-12-24
title: "Internals do G1: Regiões, Objetos Humongous e Evacuation Failure"
summary: Como o G1 divide a memória, por que arrays um pouco maiores que meia região desperdiçam metade do heap e o que fazer quando não há para onde copiar.
---
## Objective

O G1 é o coletor de lixo padrão em servidores. Ele divide a memória em pedaços iguais, chamados de **regiões**. Esta lição explica como isso funciona e mostra dois problemas que medi: objetos grandes que desperdiçam metade da memória e a coleta que não tem mais para onde copiar.

## Use Cases

- Entender por que a memória acabou com "metade livre".
- Ler `Humongous` e `Evacuation Failure` no log.
- Decidir o tamanho do heap.

## Deep Dive

Rodei tudo com o JDK 25 e um heap de 256 MB.

### As regiões

Cada região é para objetos novos (eden), para os que sobreviveram (survivor) ou para os antigos (old). Em uma coleta, o G1 **copia** o que está vivo para regiões vazias e libera as antigas inteiras. Por isso ele sempre precisa de algum espaço livre.

Por padrão, o tamanho da região depende do heap:

| `-Xmx` | Região |
|---|---|
| 1 GB | 1 MB |
| 4 GB | 2 MB |
| 16 GB | 8 MB |
| 32 GB | 16 MB |

### Objetos grandes desperdiçam memória

Um objeto com metade de uma região ou mais é **humongous**. Ele ocupa regiões inteiras, e ninguém usa o que sobra. Com regiões de 1 MB:

| Tamanho de cada array | Quantos cabem | Memória útil |
|---|---|---|
| 500 KB | 508 | 248 MB |
| **520 KB** | **254** | **128 MB** |
| 1.000 KB | 254 | 248 MB |
| **1.100 KB** | **127** | **136 MB** |

Com 20 KB a mais por array, **metade** da memória sumiu.

Quem cria objetos assim: arquivos lidos inteiros na memória, JSON grande, uma lista com milhões de itens.

O que fazer, em ordem:

1. Leia e escreva em partes (`InputStream`, blocos de 64 KB).
2. Dê o tamanho inicial a uma lista grande, para ela não crescer copiando.
3. Se você não pode mudar o código, aumente a região: `-XX:G1HeapRegionSize=4m`.

### Quando não há para onde copiar

Mantive uma quantidade fixa de objetos vivos e criei outros sem parar:

| Objetos vivos | Coletas | Com `Evacuation Failure` | `Pause Full` |
|---|---|---|---|
| 60 MB (23% do heap) | 139 | 0 | 0 |
| 140 MB (55%) | 272 | 3 | 1 |
| 200 MB (78%) | 236 | **114** | **55** |

```
Pause Young (Concurrent Start) (G1 Evacuation Pause) (Evacuation Failure: Allocation) 246M->250M(256M)
```

O `Pause Full` é a coleta do heap inteiro com a aplicação parada. Em um heap grande, leva segundos.

Se isso aparece, o heap é pequeno para o que está vivo. Aumente o `-Xmx` ou guarde menos objetos. Uma regra prática: o que está vivo não deve passar de metade do heap.

### Ligue o log

```
-Xlog:gc*:file=gc.log:time,uptime:filecount=5,filesize=20m
```

Ele não custa quase nada. Procure por `Humongous`, `Evacuation Failure` e `Pause Full`.

## Trade-offs

- **O `-XX:MaxGCPauseMillis` é uma meta, não uma garantia.** Um número muito baixo faz o G1 coletar vezes demais.
- **Não fixe o tamanho da área jovem (`-Xmn`).** O G1 a ajusta sozinho para cumprir a meta.
- **Regiões maiores são menos regiões.** Com poucas, o G1 tem menos liberdade para escolher. Mude isso só por causa de objetos humongous.

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 6 "Garbage Collection Algorithms", "The G1 GC" section, pp. 172-192 — book
- [HotSpot Virtual Machine Garbage Collection Tuning Guide — Java SE 25](https://docs.oracle.com/en/java/javase/25/gctuning/garbage-first-garbage-collector.html) — doc
- [JEP 307: Parallel Full GC for G1](https://openjdk.org/jeps/307) — doc
- [JDK-8199262: Adaptive IHOP](https://bugs.openjdk.org/browse/JDK-8199262) — doc
