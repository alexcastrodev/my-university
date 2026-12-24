---
version: 1.1
updatedAt: 2026-12-24
title: "Servidores NIO, Respostas Assíncronas e Virtual Threads"
summary: Pool de threads, NIO e virtual threads atendendo 1.000 conexões: o tempo de cada um e o que acontece quando você bloqueia o event loop.
---
## Objective

Um servidor passa a maior parte do tempo **esperando**: o banco, outra API, o cliente. Esta lição compara três formas de atender 1.000 conexões ao mesmo tempo e mostra por que as virtual threads tornaram desnecessária a maior parte do código assíncrono.

## Use Cases

- Escolher entre um pool de threads, NIO e virtual threads.
- Entender por que um servidor para de responder com a CPU em 5%.
- Evitar bloquear a única thread de um event loop.

## Deep Dive

Rodei tudo com o JDK 25. Cada pedido espera 100 ms, como se consultasse um banco.

### As três formas

| Forma | 1.000 conexões simultâneas |
|---|---|
| pool de 50 threads | 2.234 ms |
| selector (NIO), uma thread | 216 ms |
| **virtual threads** | **171 ms** |

### Pool: as threads acabam

Cada conexão ocupa uma thread enquanto espera. Com 50 threads e 1.000 pedidos de 100 ms, são 20 rodadas: 2 segundos. A CPU não faz quase nada. O que cresce é a fila.

### Selector: uma thread cuida de todas

Com o NIO, uma thread pergunta ao sistema "quais conexões têm algo para ler?" e cuida só dessas. É a base do Netty, do event loop e do WebFlux.

O preço é o código: nada pode esperar. Você escreve o que fazer **depois**, com callbacks ou tipos reativos.

E há uma armadilha. Coloquei uma espera de 100 ms **dentro** do event loop:

| | Tempo |
|---|---|
| 1.000 conexões, sem bloquear | 216 ms |
| **50** conexões, com a espera dentro | **5.329 ms** |

Enquanto a única thread espera, ninguém é atendido. Uma consulta JDBC ou um `Thread.sleep` no lugar errado faz isso com o servidor inteiro.

### Virtual threads: código simples, mesmo resultado

```java
try (var server = new ServerSocket(8080);
     var executor = Executors.newVirtualThreadPerTaskExecutor()) {
  while (true) {
    var socket = server.accept();
    executor.submit(() -> answer(socket));
  }
}
```

O `answer` lê, consulta e escreve, uma linha depois da outra, com exceções normais. Quando ele espera, a virtual thread deixa a thread real livre para outra. Dentro do Java, por baixo, é o mesmo mecanismo do NIO.

No Spring Boot, uma linha liga isso:

```properties
spring.threads.virtual.enabled=true
```

### O limite vai para outro lugar

Com 1.000 pedidos ao mesmo tempo, o banco recebe 1.000 pedidos de conexão. Se o pool dele tem 10, a fila agora está ali. Limite o que é escasso com um `Semaphore` ou com o tamanho do pool de conexões (veja `thread-pool-sizing`).

### O que escolher

| Situação | Escolha |
|---|---|
| API comum, com banco e chamadas a outros | **virtual threads** |
| cálculo que usa CPU | pool com o número de núcleos |
| proxy, ou muitas conexões abertas com dados passando o tempo todo | Netty ou outro baseado em NIO |

## Trade-offs

- **Virtual threads não deixam nada mais rápido.** Elas só permitem muitas esperas ao mesmo tempo.
- **Você não precisa reescrever o que já funciona com WebFlux.** Mas, em um projeto novo, pense se a complexidade vale a pena.
- **Antes do JDK 24, um `synchronized` com uma espera dentro prendia a thread real.** Com o JDK 21, procure isso no seu código e nas bibliotecas.

## Documentation Links

- Scott Oaks, *Java Performance: The Definitive Guide*, 2nd Edition (O'Reilly, 2020) — Chapter 10 "Java Servers", pp. 307-315 — book
- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444) — doc
- [JEP 491: Synchronize Virtual Threads without Pinning](https://openjdk.org/jeps/491) — doc
- [Selector — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/channels/Selector.html) — doc
