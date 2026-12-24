---
version: 1.2
updatedAt: 2026-12-24
summary: "Com 250 MB de heap, o programa usou 10 vezes mais CPU do que com 800 MB, fazendo o mesmo trabalho. E acima de 800 MB não se ganhou mais nada. Como escolher o heap medindo, e o padrão que desperdiça o seu contêiner."
title: Dimensionando o Heap da JVM: a Economia de RAM e CPU na Prática
---
## Objective

Quanta memória dar ao Java? Pouca sai caro, e não só quando acontece um `OutOfMemoryError`. Rodei o mesmo programa, que sempre tem cerca de 200 MB de dados em uso, com tamanhos diferentes de heap:

| Heap | Tempo | CPU usada | Tempo no coletor de lixo |
|---|---|---|---|
| 260 MB | 2.853 ms | **7.460 ms** | 2.189 ms |
| 400 MB | 1.095 ms | 2.180 ms | 460 ms |
| 800 MB | **681 ms** | **750 ms** | 29 ms |
| 1.600 MB | 711 ms | 840 ms | 47 ms |
| 3.200 MB | 802 ms | 1.020 ms | 76 ms |

Economizar memória custou 10 vezes mais CPU. De 800 MB em diante, não houve mais ganho.

Esta lição mostra como achar esse ponto na sua aplicação.

## Use Cases

- Escolher a memória de um contêiner.
- Entender o uso alto de CPU em uma aplicação que faz pouco.
- Diminuir a conta sem deixar a aplicação mais lenta.

## Deep Dive

Rodei com Java 25, em 4 CPUs, com o coletor Parallel. Cada número é o do meio entre 3 execuções.

### Por que pouca memória gasta CPU

Cada vez que o heap enche, o coletor trabalha. Com pouco espaço sobrando, ele enche o tempo todo: foram 248 coletas com 260 MB, e 56 com 800 MB. Veja [como se troca memória por CPU](gc-ram-cpu-tradeoff).

E por que piorou um pouco com 3.200 MB? O sistema operacional só entrega a memória quando ela é usada pela primeira vez, e isso leva tempo. Quando pedi tudo no começo, com `-XX:+AlwaysPreTouch`, caiu de 802 para 671 ms, igual aos outros.

### O padrão usa só um quarto

Se você não disser nada, o Java usa **25%** da memória do contêiner:

| Contêiner | Heap padrão | Com 70% |
|---|---|---|
| 512 MB | 128 MB | 360 MB |
| 1 GB | 256 MB | 718 MB |
| 4 GB | 1 GB | 2.868 MB |

Você paga por 1 GB e usa 256 MB. Em um contêiner que só roda a sua aplicação, diga quanto quer:

```bash
java -XX:MaxRAMPercentage=70 -jar app.jar
```

Não use 100%: threads, classes e buffers vivem **fora** do heap. Se o total passar do limite, o sistema mata o contêiner, sem nenhuma mensagem do Java. Veja [a memória fora do heap](native-memory-and-footprint).

### Como escolher

1. Meça quanto continua em uso **depois** de uma coleta, com a aplicação sob carga. Está no [log do GC](reading-gc-logs-and-safepoint-pauses).
2. Comece com um heap de 3 a 4 vezes esse número. No meu teste, 800 MB é 4 vezes 200 MB.
3. Olhe quanto da CPU vai para o coletor. Se passar de 5%, tente mais memória.
4. Se aumentar não muda nada, volte atrás.

### A memória vem junto com a CPU

Na nuvem, você costuma comprar as duas juntas: uma máquina comum tem de 2 a 4 GB para cada núcleo. Se a sua aplicação usa o núcleo inteiro e deixa memória sobrando, essa memória já está paga. Dê-a ao heap.

## Trade-offs

- **Os números são de um programa**: o seu tem outro ritmo. Copie o método, e não os 800 MB.
- **`-Xmx` ou porcentagem**: a porcentagem acompanha o contêiner quando alguém muda o tamanho dele. O `-Xmx` é exato.
- **Heaps muito grandes**: dependendo do coletor, as pausas crescem. Veja [como escolher um](choosing-a-garbage-collector).
- **Mais memória esconde um vazamento**: se o uso depois de cada coleta sempre sobe, é só questão de tempo. Veja [como encontrá-lo](heap-analysis-and-oom-diagnosis).

## Documentation Links

- [JDK Flight Recorder documentation — Java SE 25](https://docs.oracle.com/en/java/javase/25/jfapi/index.html) — doc
- [ThreadMXBean — Java SE 25 & JDK 25 (com.sun.management)](https://docs.oracle.com/en/java/javase/25/docs/api/jdk.management/com/sun/management/ThreadMXBean.html) — doc
- [MemoryMXBean — Java SE 26 & JDK 26 (getTotalGcCpuTime)](https://docs.oracle.com/en/java/javase/26/docs/api/java.management/java/lang/management/MemoryMXBean.html) — doc
- [JEP draft 8377305: Adaptive Heap Sizing for ZGC](https://openjdk.org/jeps/8377305) — doc
