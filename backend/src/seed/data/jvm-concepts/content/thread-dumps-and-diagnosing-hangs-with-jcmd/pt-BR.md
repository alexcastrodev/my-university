---
version: 1.0
updatedAt: 2026-12-23
title: Thread Dumps: Diagnosticando Travamentos com jcmd
summary: Como tirar e ler um thread dump, reconhecer uma thread que queima CPU e um deadlock, e por que o Thread.print não mostra threads virtuais travadas, com saídas reais do JDK 25.
---
## Objective

Diagnosticar um processo Java travado ou queimando CPU usando só o `jcmd`: tirar um thread dump, ler as linhas que importam, reconhecer um deadlock e saber qual dump mostra as threads virtuais.

## Use Cases

- Um serviço para de responder, mas o processo está vivo e a CPU está ociosa.
- Um núcleo fica em 100% e ninguém sabe qual código está rodando.
- Uma aplicação com threads virtuais trava, e o thread dump clássico parece perfeitamente saudável.

## Deep Dive

### Tirando o dump

```
jcmd                              # lista os processos Java e seus ids
jcmd <pid> Thread.print -l        # todas as threads de plataforma; -l inclui os locks de java.util.concurrent
```

Tire três dumps, com cerca de dez segundos entre eles. Um dump mostra onde as threads estão. Três mostram quem não se move, e essa é a pergunta quando algo trava.

### Lendo uma thread

```
"transfer-1" #25 [27139] prio=5 os_prio=31 cpu=0.20ms elapsed=2.06s ... waiting for monitor entry
   java.lang.Thread.State: BLOCKED (on object monitor)
        at Dead.lambda$main$0(Dead.java:7)
        - waiting to lock <0x0000007024017c80> (a java.lang.Object)
        - locked <0x0000007024017c70> (a java.lang.Object)
```

Três coisas carregam quase toda a informação:

- **O estado.** `BLOCKED` espera para entrar em um bloco `synchronized`. `WAITING` e `TIMED_WAITING` estão estacionadas: em um `ReentrantLock`, uma fila, um future ou `sleep`. `RUNNABLE` está rodando ou pronta para rodar, e também cobre uma thread parada em uma leitura nativa de socket.
- **`cpu` contra `elapsed`.** Uma thread que gastou 0,20 ms de CPU em 2 segundos está esperando. Uma com `cpu=2039.33ms elapsed=2.05s` ocupou um núcleo inteiro desde que nasceu: esse é o seu 100%.
- **Os endereços.** O id em `waiting to lock` é o mesmo que aparece em `locked` na thread que o segura. Seguir essa corrente leva ao culpado.

Um pool ocioso é cheio de threads em `WAITING`, e isso é normal. Procure o que destoa: muitas threads paradas no mesmo endereço, ou uma thread de requisição no mesmo frame nos três dumps.

### Deadlock

Duas threads pegam os mesmos dois locks em ordens opostas:

```java
new Thread(() -> { synchronized (A) { pause(); synchronized (B) { } } }, "transfer-1").start();
new Thread(() -> { synchronized (B) { pause(); synchronized (A) { } } }, "transfer-2").start();
```

A JVM encontra o ciclo e o imprime no fim do dump:

```
Found one Java-level deadlock:
"transfer-1":
  waiting to lock monitor (object 0x0000007024017c80), which is held by "transfer-2"
"transfer-2":
  waiting to lock monitor (object 0x0000007024017c70), which is held by "transfer-1"
```

Em 1971, Coffman, Elphick e Shoshani listaram as quatro condições que precisam valer juntas para haver deadlock: exclusão mútua, segurar e esperar, ausência de preempção e espera circular. Quebrar uma já basta. Em código de aplicação, a escolha comum é a última: pegar os locks sempre na mesma ordem global.

```java
Account first = from.id() < to.id() ? from : to;
Account second = first == from ? to : from;
synchronized (first) { synchronized (second) { transfer(from, to, amount); } }
```

### Threads virtuais precisam do outro dump

O `Thread.print` lista só threads de plataforma. Em um teste com dois deadlocks, um entre threads de plataforma e outro entre threads virtuais, ele relatou "Found 1 deadlock" e nem mencionou as virtuais. Elas aparecem no dump mais novo:

```
jcmd <pid> Thread.dump_to_file -format=json /tmp/threads.json
```

```json
{ "tid": "28", "virtual": true, "name": "v-order-1", "state": "WAITING",
  "parkBlocker": { "object": "java.util.concurrent.locks.ReentrantLock$NonfairSync@6d8dd164" },
  "stack": [ "...", "Dead.lambda$main$2(Dead.java:10)", "..." ] }
```

Quando chegou junto com as threads virtuais (JEP 444), esse formato não trazia informação de locks. O JDK 25 a acrescentou: `blockedOn`, `parkBlocker` e `monitorsOwned`. Ele continua sem procurar ciclos, então é você quem casa os identificadores.

## Trade-offs

- **O `Thread.print` para a aplicação enquanto coleta**: em geral por milissegundos, mais com milhares de threads. O `Thread.dump_to_file` não pausa, então as threads são capturadas em momentos um pouco diferentes e duas delas podem parecer inconsistentes.
- **Um dump é uma fotografia, não um perfil**: ele acha o que está travado, não o que está lento. Para "onde o tempo vai", use um profiler de amostragem.
- **A detecção automática tem o mesmo ponto cego**: `ThreadMXBean.findDeadlockedThreads()` ignora ciclos de threads virtuais.

  ```java
  long[] ids = ManagementFactory.getThreadMXBean().findDeadlockedThreads();
  // null não prova que não há deadlock se a aplicação usa threads virtuais
  ```
- **Dumps podem vazar dados**: nomes de threads costumam levar ids de usuário ou URLs. Trate o arquivo como um log antes de anexá-lo a um ticket público.
- **São os nomes que tornam um dump legível**: `pool-3-thread-7` não diz nada. Dê a cada pool uma `ThreadFactory` com nome.

## Documentation Links

- [O comando jcmd, JDK 25](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jcmd.html): doc
- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444), seção sobre observar threads virtuais: doc
- [JDK-8356870: atualizações do Thread.dump_to_file](https://bugs.openjdk.org/browse/JDK-8356870): issue
- [Coffman, Elphick, Shoshani, *System Deadlocks* (ACM Computing Surveys, 1971)](https://doi.org/10.1145/356586.356588): paper
- [Brian Goetz et al., *Java Concurrency in Practice* (Addison-Wesley, 2006)](https://jcip.net/), capítulo 10 "Avoiding Liveness Hazards": livro
