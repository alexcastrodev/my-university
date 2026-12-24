---
version: 1.2
updatedAt: 2026-12-24
title: "Reduzindo Contenção de Locks: Escopo, Granularidade e Striping"
summary: "4 threads levaram 92 ms para fazer o que uma só fez em 56 ms. O lock colocou todas em uma fila. Quatro jeitos de encurtar a fila, do mais simples ao mais trabalhoso, todos medidos."
---
## Objective

Dividi o mesmo trabalho entre 4 threads, com tudo dentro de um lock:

| | Tempo |
|---|---|
| 1 thread | 56 ms |
| 4 threads | **92 ms** |

Com 4 vezes mais threads, ficou **mais lento**. Só uma trabalha por vez, e as outras gastam tempo entrando e saindo da fila. Isso se chama **contenção**.

Esta lição mostra quatro jeitos de diminuí-la. Comece pelo primeiro.

## Use Cases

- A CPU está ociosa, há muitas requisições esperando, e mais threads não ajudam.
- Um thread dump mostra muitas threads `BLOCKED` no mesmo lock.
- Um contador usado por todas as requisições.

## Deep Dive

Medi com Java 25, em 4 núcleos.

### 1. Segure o lock por menos tempo

```java
synchronized void record(int id) {
    long value = calculate(id);     // slow, and does not touch shared data
    total += value;
}
```

O cálculo não precisa do lock. Tire-o de lá:

```java
void record(int id) {
    long value = calculate(id);     // each thread calculates on its own
    synchronized (this) {
        total += value;
    }
}
```

Foi de 92 para 48 ms. Faça o mesmo com mensagens de log, conversões, e principalmente **chamadas à rede ou ao banco**: nunca as faça segurando um lock.

### 2. Vários locks em vez de um

Quem muda a conta 7 não precisa esperar quem muda a conta 8. Em vez de um lock para tudo, use vários, e escolha pelo número da conta:

```java
class Balances {
    private final long[] balance = new long[1024];
    private final Object[] locks = new Object[64];

    Balances() {
        for (int i = 0; i < locks.length; i++) locks[i] = new Object();
    }

    void add(int account, long value) {
        synchronized (locks[account % locks.length]) {
            balance[account] += value;
        }
    }
}
```

Com 1.024 contas, 4 threads, e o cálculo dentro do lock:

| Locks | Tempo |
|---|---|
| 1 | 97 ms |
| 4 | 33 ms |
| 16 | 20 ms |
| 64 | **17 ms** |

De 16 para 64 muda pouco, porque as 4 threads já quase não se encontram.

### 3. Use o que já está pronto

O `ConcurrentHashMap` já faz isso por dentro. 8 threads, 500 mil operações cada:

| Mapa | Só leituras | 10% de escritas |
|---|---|---|
| `Collections.synchronizedMap` | 126 ms | 206 ms |
| `ConcurrentHashMap` | **8 ms** | **21 ms** |

Trocar uma linha aqui rende mais do que a maioria das otimizações.

### 4. Contadores: `LongAdder`

Em um `AtomicLong`, todas as threads disputam o mesmo número. O `LongAdder` guarda vários números, cada thread soma em um, e o `sum()` junta todos. 8 threads, 1 milhão cada:

| | Tempo |
|---|---|
| `AtomicLong` | 193 ms |
| `LongAdder` | **38 ms** |

Neste mesmo laço, o `synchronized` levou 36 ms. Um laço que só conta não é um programa de verdade: meça no seu.

### Até onde dá para ir

Se 5% do trabalho só pode ser feito um por vez, este é o limite, pela lei de Amdahl:

| Núcleos | Quantas vezes mais rápido |
|---|---|
| 8 | 5,9 |
| 64 | 15,4 |
| Infinitos | **20** |

Por isso, diminuir o que está dentro do lock vale mais do que comprar núcleos.

## Trade-offs

- **Pequeno demais também é erro**: se dois valores precisam mudar juntos, deixe-os no mesmo bloco. Se você os separar, outra thread vê um novo e o outro antigo.
- **Vários locks podem travar uns aos outros**: se uma operação precisa de dois deles, pegue-os sempre na mesma ordem. Veja [como evitar deadlock](deadlock-lock-ordering-and-avoidance).
- **O `sum()` não é exato enquanto outros somam**: ele serve para estatísticas, não para decidir se ainda há estoque.
- **Meça antes**: um lock que ninguém disputa é barato. Procure threads `BLOCKED` em um thread dump antes de mudar algo.

## Documentation Links

- [LongAdder — java.util.concurrent.atomic](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/LongAdder.html) — doc
- [LongAccumulator — java.util.concurrent.atomic](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/LongAccumulator.html) — doc
- [AtomicLong — java.util.concurrent.atomic](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/AtomicLong.html) — doc
- [ConcurrentHashMap — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html) — doc
- [ReentrantReadWriteLock — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/ReentrantReadWriteLock.html) — doc
- [ReadWriteLock — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/ReadWriteLock.html) — doc
