---
version: 1.2
updatedAt: 2026-12-24
title: "AbstractQueuedSynchronizer: o Que Existe por Baixo de Lock e Semaphore"
summary: "Um lock de 15 linhas que conta certo com 8 threads. ReentrantLock, Semaphore e CountDownLatch usam a mesma máquina: um número, uma fila, e dois métodos que você preenche."
---
## Objective

`ReentrantLock`, `Semaphore` e `CountDownLatch` parecem muito diferentes. Por dentro, são construídos sobre a mesma classe: a `AbstractQueuedSynchronizer`, ou **AQS**. Ela guarda:

- **um número**, o estado;
- **uma fila** de threads que estão esperando.

Quem constrói sobre ela só responde uma pergunta: "com este número, esta thread pode seguir?". Colocar as threads para dormir e acordá-las, a parte difícil, já está pronto.

Nesta lição montamos um lock com ela. Com 8 threads somando 200 mil cada:

| | Resultado |
|---|---|
| Esperado | 1.600.000 |
| Sem lock | 508.843 |
| Com o nosso lock | **1.600.000** |

## Use Cases

- Entender o que um thread dump diz quando `AbstractQueuedSynchronizer` aparece nele.
- Entender por que o `ReentrantLock` pede um `unlock()` para cada `lock()`.
- Montar um jeito de esperar que não existe pronto. É raro.

## Deep Dive

Rodei tudo com Java 25.

### Um lock

Estado 0 é livre, e 1 é ocupado:

```java
class OneAtATime {
    private static class Sync extends AbstractQueuedSynchronizer {
        protected boolean tryAcquire(int n) {
            return compareAndSetState(0, 1);   // free? then it is mine
        }
        protected boolean tryRelease(int n) {
            setState(0);
            return true;                       // wake up the next one
        }
    }

    private final Sync sync = new Sync();

    void lock()   { sync.acquire(1); }
    void unlock() { sync.release(1); }
}
```

O que acontece em cada chamada:

```mermaid
flowchart TD
    A["lock()"] --> B{"tryAcquire: deu certo?"}
    B -->|sim| C["Segue em frente"]
    B -->|não| D["Entra na fila e dorme"]
    E["unlock()"] --> F["tryRelease: libera"]
    F --> G["Acorda o primeiro da fila"]
    D -.-> G
    G --> B
```

### Por que `compareAndSetState`

Duas threads podem chegar juntas, e as duas veem 0. Com "ler, depois escrever", as duas entrariam. O `compareAndSetState(0, 1)` faz as duas coisas em um passo só: ele só escreve 1 se ainda for 0. Uma delas vence, e a outra vai para a fila.

### O nosso lock tem um defeito

Se a mesma thread chamar `lock()` duas vezes, ela espera por si mesma, para sempre. Rodei, e a thread ficou em `WAITING`.

O `ReentrantLock` resolve isso guardando mais duas coisas: **quem** está com o lock, e **quantas vezes**. O estado vira um contador:

| Chamada | Estado |
|---|---|
| `lock()` | 1 |
| `lock()` de novo, mesma thread | 2 |
| `unlock()` | 1: ainda trancado |
| `unlock()` | 0: livre |

### Um portão: muitas passam juntas

Um lock deixa entrar uma por vez. Um portão, quando abre, deixa todas entrarem. Para isso existem os métodos `Shared`:

```java
class Gate {
    private static class Sync extends AbstractQueuedSynchronizer {
        protected int tryAcquireShared(int n) {
            return getState() == 1 ? 1 : -1;   // negative: wait
        }
        protected boolean tryReleaseShared(int n) {
            setState(1);
            return true;
        }
    }

    private final Sync sync = new Sync();

    void await() throws InterruptedException { sync.acquireSharedInterruptibly(1); }
    void open()                              { sync.releaseShared(1); }
}
```

Com 5 threads esperando, nenhuma passou antes do `open()`, e as 5 passaram depois dele.

### O que o número significa em cada uma

| Classe | Estado |
|---|---|
| `ReentrantLock` | Quantas vezes o dono trancou |
| `Semaphore` | Quantas permissões restam |
| `CountDownLatch` | Quanto falta para chegar a zero |
| `ReentrantReadWriteLock` | Metade para os leitores, metade para o escritor |

### Em um thread dump

Uma linha com `AbstractQueuedSynchronizer.acquire` quer dizer: esta thread está na fila de algum lock. Olhe as linhas **abaixo** dela para saber qual, e em que ponto do seu código.

## Trade-offs

- **Quase nunca escreva um**: olhe antes o `Semaphore`, o `CountDownLatch` e [as outras ferramentas prontas](concurrency-utilities-executors-and-synchronizers). Elas são testadas, e quem lê já as conhece.
- **Deixe o `Sync` privado**: se a sua classe estender a AQS diretamente, qualquer um pode chamar `release` de fora e abrir o lock.
- **O nosso lock não confere quem libera**: qualquer thread pode chamar `unlock()`. O `ReentrantLock` lança `IllegalMonitorStateException`.
- **O estado é só um `int`**: se a condição para esperar depende de mais coisas, um `ReentrantLock` com uma `Condition` é mais simples.

## Documentation Links

- [AbstractQueuedSynchronizer — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/AbstractQueuedSynchronizer.html) — doc
- [AbstractQueuedSynchronizer.ConditionObject — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/AbstractQueuedSynchronizer.ConditionObject.html) — doc
- [ReentrantLock — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/ReentrantLock.html) — doc
- [Semaphore — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/Semaphore.html) — doc
- [CountDownLatch — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/CountDownLatch.html) — doc
- [ReentrantReadWriteLock — java.util.concurrent.locks](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/locks/ReentrantReadWriteLock.html) — doc
