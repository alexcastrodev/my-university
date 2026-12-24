---
version: 1.2
updatedAt: 2026-12-24
title: Encerrando um ExecutorService, e Como a JVM Decide Sair
summary: "O programa imprimiu “main ended” e nunca terminou, por causa de um pool esquecido. Com threads virtuais é o contrário: a JVM sai e o trabalho se perde. Como parar sem perder nada."
---
## Objective

A JVM termina quando a última thread **normal** acaba. Dois programas curtos mostram os dois jeitos de errar isso:

| O `main` iniciou | O que aconteceu |
|---|---|
| Um pool, sem fechar | **Nunca terminou**: as threads do pool continuam esperando trabalho |
| Uma thread virtual de 300 ms | Terminou na hora: **o trabalho se perdeu** |

Esta lição mostra como terminar o trabalho, parar o pool, e sair.

## Use Cases

- Terminar os pedidos em andamento antes de subir uma versão nova.
- Descobrir por que um programa não termina.
- Fechar arquivos e conexões na saída.

## Deep Dive

Rodei tudo com Java 25.

### O jeito simples: `try`

```java
try (var pool = Executors.newFixedThreadPool(4)) {
    pool.submit(() -> sendEmail());
}   // waits here until everything finishes
```

Quando o bloco termina, o `close()` chama o `shutdown()` e espera as tarefas. Ele não tem limite de tempo: se uma tarefa nunca acaba, o bloco também não.

### Com limite de tempo

```java
pool.shutdown();                                     // nothing new gets in
if (!pool.awaitTermination(20, TimeUnit.SECONDS)) {
    List<Runnable> notStarted = pool.shutdownNow();  // interrupts the ones running
    log(notStarted.size() + " tasks were not started");
}
```

| Método | Tarefas novas | Na fila | Rodando |
|---|---|---|---|
| `shutdown()` | Recusa | Vão rodar | Vão terminar |
| `shutdownNow()` | Recusa | Devolve | Pede que parem |

Nenhum dos dois espera. Quem espera é o `awaitTermination`. Eu tinha 5 tarefas em um pool de 1 thread: o `shutdownNow()` devolveu as 4 que não tinham começado. Uma tarefa enviada depois disso recebe `RejectedExecutionException`.

### O `shutdownNow` só pede

Ele interrompe a thread, mas o Java não para nada à força. Uma tarefa em um laço que nunca olha a interrupção continuou rodando. A tarefa precisa colaborar:

```java
while (!Thread.currentThread().isInterrupted()) {
    processOne();
}
```

Veja [como cancelar uma tarefa](task-cancellation-and-interruption).

### Por quem a JVM espera

| Thread | A JVM espera? |
|---|---|
| Normal | Sim |
| Daemon | Não |
| Virtual | Não: ela é sempre daemon |

Quando a JVM sai, uma thread daemon some no meio do que estava fazendo. No meu teste, nem o `finally` dela rodou. Por isso, nunca deixe um trabalho importante só nela.

### Fazendo algo na saída

```java
Runtime.getRuntime().addShutdownHook(new Thread(() -> closeEverything()));
```

| Como terminou | O hook rodou? | Código de saída |
|---|---|---|
| `kill` (SIGTERM), como fazem o Docker e o Kubernetes | Sim | 143 |
| `kill -9` (SIGKILL) | **Não** | 137 |
| `Runtime.halt(3)` | **Não** | 3 |

O Docker espera 10 segundos entre o primeiro e o segundo, e o Kubernetes, 30. Todo o encerramento precisa caber nesse tempo. O Spring Boot já faz isso por você: veja a configuração `server.shutdown` dele.

### Parando um consumidor

Se você escreveu um laço que lê de uma `BlockingQueue`, envie um item especial que quer dizer "pare", e saia do laço ao recebê-lo. Tudo o que chegou antes é processado primeiro. Com vários consumidores, envie um para cada.

## Trade-offs

- **Esperar ou perder**: o `shutdown()` não perde nada, mas pode demorar. O `shutdownNow()` é rápido, mas deixa tarefas por fazer. O comum é o primeiro, com um limite, e depois o segundo.
- **Um erro em um `submit` não aparece**: ele fica no `Future`. Veja [as ferramentas de concorrência](concurrency-utilities-executors-and-synchronizers).
- **Os hooks rodam ao mesmo tempo, sem ordem**: se um depende do outro, coloque os dois no mesmo hook.
- **Nem o hook é garantido**: a luz pode acabar. O que não pode ser perdido já precisa estar salvo.

## Documentation Links

- [ExecutorService — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ExecutorService.html) — doc
- [ExecutorService.shutdown() — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ExecutorService.html#shutdown()) — doc
- [ExecutorService.shutdownNow() — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ExecutorService.html#shutdownNow()) — doc
- [ExecutorService.awaitTermination(long, TimeUnit) — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ExecutorService.html#awaitTermination(long,java.util.concurrent.TimeUnit)) — doc
- [ExecutorService.close() — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ExecutorService.html#close()) — doc
- [BlockingQueue — java.util.concurrent](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/BlockingQueue.html) — doc
- [Thread.setUncaughtExceptionHandler — java.lang.Thread API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Thread.html#setUncaughtExceptionHandler(java.lang.Thread.UncaughtExceptionHandler)) — doc
- [Thread.setDefaultUncaughtExceptionHandler — java.lang.Thread API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Thread.html#setDefaultUncaughtExceptionHandler(java.lang.Thread.UncaughtExceptionHandler)) — doc
- [Thread.UncaughtExceptionHandler — java.lang.Thread API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Thread.UncaughtExceptionHandler.html) — doc
- [Runtime.addShutdownHook(Thread) — java.lang.Runtime API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Runtime.html#addShutdownHook(java.lang.Thread)) — doc
- [Thread.setDaemon(boolean) — java.lang.Thread API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Thread.html#setDaemon(boolean)) — doc
- [Thread.isDaemon() — java.lang.Thread API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/Thread.html#isDaemon()) — doc
