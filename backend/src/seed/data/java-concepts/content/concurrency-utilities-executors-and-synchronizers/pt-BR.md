---
version: 1.2
updatedAt: 2026-12-24
title: As Ferramentas de Concorrência: Executors, Sincronizadores e Locks
summary: "Uma tarefa que se repete a cada 20 ms lançou uma exceção e nunca mais rodou, sem nenhuma mensagem. Pools, futures, semáforos, latches e locks: para que serve cada um, e onde cada um esconde erros."
---
## Objective

O pacote `java.util.concurrent` tem ferramentas prontas para rodar tarefas ao mesmo tempo e para fazer uma esperar a outra. Elas são boas, mas algumas escondem erros. Agendei uma tarefa para repetir a cada 20 ms, e fiz com que ela falhasse na terceira vez:

| Depois de 300 ms | |
|---|---|
| Esperado | cerca de 15 execuções |
| O que aconteceu | **3 execuções, e nenhuma mensagem** |

Esta lição mostra qual ferramenta escolher, e o cuidado que cada uma pede.

## Use Cases

- Chamar dois serviços ao mesmo tempo e juntar as respostas.
- Limitar a 3 as chamadas simultâneas a um fornecedor.
- Esperar todas as partes ficarem prontas antes de receber requisições.
- Repetir uma tarefa de tempos em tempos.

## Deep Dive

Medi com Java 25, em 4 núcleos.

### Qual escolher

| Você precisa | Use |
|---|---|
| Rodar tarefas | `ExecutorService` |
| Receber o resultado de uma tarefa | `Future` |
| Limitar quantas rodam de uma vez | `Semaphore` |
| Esperar N coisas acontecerem, uma vez | `CountDownLatch` |
| Fazer um grupo se encontrar a cada rodada | `CyclicBarrier` |
| Proteger dados, desistindo se demorar | `ReentrantLock` |
| Contar | `AtomicLong` ou `LongAdder` |

### Rodando tarefas

```java
try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
    Future<Integer> price = pool.submit(() -> findPrice());
    Future<Integer> stock = pool.submit(() -> findStock());
    System.out.println(price.get() + " " + stock.get());
}
```

As duas buscas rodam ao mesmo tempo, e o `get()` espera cada uma. Quando o bloco termina, o pool é fechado.

Para tarefas que passam o tempo **esperando** (rede, banco), use threads virtuais. Mil tarefas de 20 ms cada:

| Pool | Tempo |
|---|---|
| 20 threads | 1.058 ms |
| Uma thread virtual por tarefa | **27 ms** |

Para tarefas que passam o tempo **calculando**, threads virtuais não ajudam: use um pool fixo, com cerca de uma thread por núcleo. Veja [os dois modelos de thread](thread-model-legacy-vs-virtual-threads).

### O `submit` guarda o erro para si

```java
Future<?> f = pool.submit(() -> { throw new IllegalStateException("lost"); });
// nothing is printed
f.get();   // only here: ExecutionException, caused by IllegalStateException: lost
```

A exceção fica dentro do `Future`. Se ninguém chamar o `get()`, ninguém fica sabendo. Se você não precisa do resultado, use `execute`: com ele, o erro é impresso.

### A repetição que para

É o caso do começo. Quando uma tarefa agendada lança uma exceção, o Java **cancela as próximas execuções**. Capture a exceção do lado de dentro:

```java
var timer = Executors.newScheduledThreadPool(1);
timer.scheduleAtFixedRate(() -> {
    try {
        refresh();
    } catch (RuntimeException e) {
        log(e);          // without this, the first error ends the repetition
    }
}, 0, 20, TimeUnit.MILLISECONDS);
```

### Limitando com um semáforo

```java
var permits = new Semaphore(3);

permits.acquire();
try {
    callTheSupplier();
} finally {
    permits.release();
}
```

Rodei 50 tarefas com 3 permissões: nunca houve mais de 3 de uma vez. O `finally` é essencial. Sem ele, cada erro perde uma permissão, e depois de 3 erros tudo para.

### Esperando: uma vez, ou a cada rodada

```java
var ready = new CountDownLatch(3);

// each of the 3 parts, when it finishes starting:
ready.countDown();

// whoever depends on the 3:
ready.await();
```

Um `CountDownLatch` abre uma vez e nunca mais fecha. Se o grupo precisa se encontrar várias vezes, use o `CyclicBarrier`, que recomeça sozinho.

### Um lock que desiste

O `synchronized` espera o tempo que for preciso. O `ReentrantLock` pode desistir:

```java
if (lock.tryLock(100, TimeUnit.MILLISECONDS)) {
    try {
        update();
    } finally {
        lock.unlock();
    }
} else {
    answerBusy();
}
```

Se você não precisa disso, fique com o `synchronized`: ele libera o lock sozinho, mesmo com uma exceção.

## Trade-offs

- **`Future` ou `CompletableFuture`**: o `get()` para a thread até a resposta chegar. Para encadear passos sem esperar, veja [CompletableFuture](completablefuture-composition).
- **Pool fixo**: a fila dele não tem limite. Se chegar mais do que ele consegue atender, a memória cresce. Veja [como configurar um pool](configuring-thread-pool-executor).
- **Dois atômicos não são um**: atualizar um saldo e um contador, cada um no seu `AtomicLong`, deixa outra thread ver um mudado e o outro não. Para os dois juntos, use um lock.
- **Threads virtuais não têm limite**: 10 mil tarefas podem abrir 10 mil conexões. Use um `Semaphore`.

## Lab

Neste lab você recebe a classe `WorkCoordinator`, que reúne quatro primitivas de sincronização de `java.util.concurrent` atrás de uma única classe, cada método exercitando exatamente uma delas. A ideia central é usar cada sincronizador para aquilo em que ele é bom: um portão de largada que abre uma vez, um ponto de encontro reutilizável por rodada, uma catraca que limita acesso a um recurso e um lock reentrante. Escolher a primitiva errada, ou esquecer de liberar o que adquiriu, não quebra a compilação: faz um teste falhar ou travar.

**O cenário**

Várias threads participantes precisam largar juntas, se encontrar a cada rodada, disputar um número limitado de permissões e incrementar um contador compartilhado.

- `WorkCoordinator.java`: o construtor recebe `participantCount` e `permits` e cria um `CountDownLatch` (portão de largada), um `CyclicBarrier` (encontro por rodada), um `Semaphore` (permissões), um `ReentrantLock` e um `AtomicInteger` (contador).

Note a diferença de vida útil: o portão do `CountDownLatch` nunca pode ser reaberto nem reiniciado, enquanto o `CyclicBarrier` se reinicia sozinho e serve para a próxima rodada.

**O que você vai fazer, passo a passo**

1. **Sinalizar a chegada (TODO-00).** Em `arriveAtStartupGate()`, chame `countDown()` no latch. O portão só abre depois que todos os participantes chamarem isso uma vez.
2. **Esperar o portão (TODO-01).** Em `awaitStartupGate()`, bloqueie com `await()` até a contagem chegar a zero.
3. **Encontro por rodada (TODO-02).** Em `awaitRoundBarrier()`, chame `await()` na barreira: ela bloqueia até `participantCount` threads chegarem e libera todas juntas. A mesma instância será usada de novo na rodada seguinte, ao contrário do latch.
4. **Rodar com permissão (TODO-03).** Em `runWithPermit()`, adquira uma permissão (`acquire()`), rode a tarefa e libere a permissão em um `finally`. Se a tarefa lançar e a liberação não estiver no `finally`, a permissão vaza para sempre e todo chamador futuro trava.
5. **Incrementar sob lock (TODO-04).** Em `incrementUnderLock()`, adquira o lock, incremente o contador, libere o lock em um `finally` e devolva o novo valor.

**Como saber que terminou**

`mvn test` fica todo verde, sem travar. Você deve conseguir explicar por que o latch serve para largada única e a barreira para rodadas, e o que acontece com o semáforo quando a tarefa lança uma exceção.

**Desafios opcionais**

- **TODO-05:** implemente `reentrantDoubleIncrement()`: adquira o lock e então chame `incrementUnderLock()`, que adquire o MESMO lock de novo na mesma thread, duas vezes, antes de liberar em um `finally`, devolvendo o resultado da segunda chamada. Um lock não reentrante travaria contra si mesmo aqui, e o `ReentrantLock` não.

**Pré-requisitos:** threads e `Runnable`, e noções de `synchronized` e estado mutável compartilhado.

**Como rodar:** clone o repositório, entre em `java-concepts/concurrency-utilities-executors-and-synchronizers` e rode `mvn test` (ou, da raiz, `mvn -pl java-concepts/concurrency-utilities-executors-and-synchronizers test`). Os métodos pendentes lançam `UnsupportedOperationException("Not implemented yet.")` com um comentário `TODO-NN`, então os testes vermelhos são o seu checklist.

## Documentation Links

- [ExecutorService — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ExecutorService.html) — doc
- [Executors — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/Executors.html) — doc
- [Future — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/Future.html) — doc
- [CompletableFuture — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/CompletableFuture.html) — doc
- [CountDownLatch — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/CountDownLatch.html) — doc
- [Semaphore — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/Semaphore.html) — doc
- [ReentrantLock — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/ReentrantLock.html) — doc
- [AtomicInteger — java.util.concurrent.atomic](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/atomic/AtomicInteger.html) — doc
