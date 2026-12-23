---
version: 1.0
updatedAt: 2026-12-23
title: "Virtual threads e graceful shutdown no Spring Boot"
summary: "Onde as virtual threads ajudam e onde não mudam nada, com números: 2.000 requisições em espera de 2,1 s para cerca de 0,7 s, e nenhum ganho quando o limite é o pool do banco. E o desligamento: a requisição em andamento que termina, e a tarefa @Async que some sem aviso."
---
## Objective

Um servidor atende muitas requisições ao mesmo tempo, e a maioria só está esperando: o banco, outro serviço. A questão é quanto custa uma requisição que espera. Com uma thread do sistema operacional para cada uma, custa caro, e há um limite. Com **virtual threads**, custa pouco.

O debate é antigo. Em 2003, von Behren, Condit e Brewer contestaram a ideia de que um servidor com muita concorrência precisa de código baseado em eventos. As fraquezas atribuídas às threads, disseram, eram das implementações da época, e não do modelo. O Java 21 entregou essa implementação, e o Spring Boot a liga com uma propriedade.

Este concept mede onde isso ajuda, onde não muda nada, e o que quebra em silêncio quando a aplicação é desligada. Spring Boot 4.2.1, Java 25, em um contêiner com 2 CPUs.

## Use Cases

- **Serviços que chamam outros serviços** e passam a maior parte do tempo esperando.
- **Muitas conexões lentas** ao mesmo tempo.
- **Fazer deploy sem perder requisições** em andamento.
- **Tarefas em segundo plano** que precisam terminar antes de o processo acabar.

## Deep Dive

### Uma propriedade

```properties
spring.threads.virtual.enabled=true
```

O Tomcat, o `@Async` e as tarefas agendadas passam a usar virtual threads. O código do controller não muda.

### Onde ajuda: espera

2.000 requisições simultâneas, cada uma esperando 200 ms:

| Threads | Tempo total | Atendidas ao mesmo tempo | Threads do SO |
|---|---|---|---|
| de plataforma (padrão) | 2,06 a 2,14 s | 200 | 219 |
| virtuais | 0,60 a 0,81 s em 4 de 5 rodadas, 1,63 s na outra | até 1.999 | 23 |

A primeira linha pode ser calculada sem teste. Pela lei de Little, a vazão é a concorrência dividida pelo tempo: 200 threads / 0,2 s = 1.000 requisições por segundo, então 2.000 levam 2 segundos. O limite de 200 threads do Tomcat era o gargalo.

### Onde não muda nada: outro limite

500 requisições, cada uma com uma consulta de 50 ms, e o pool padrão de 10 conexões:

| Threads | Tempo total |
|---|---|
| de plataforma | 2,9 s |
| virtuais | 2,9 s |

A mesma conta: 10 / 0,05 s = 200 por segundo. O gargalo é o pool. As virtual threads só mudam a fila de lugar, e agora milhares de requisições podem esperar por uma conexão e estourar o timeout juntas.

E aqui está a mudança que pede atenção: o limite de 200 threads **protegia** as dependências por acidente. Sem ele, 2.000 requisições chegam de uma vez ao próximo serviço. Ponha um limite explícito onde importa, por exemplo com `@ConcurrencyLimit` (veja `resilience-retryable-concurrency-limit-and-circuit-breakers`).

### Trabalho de CPU

Uma virtual thread não deixa um cálculo mais rápido. 300 requisições com 35 ms de cálculo puro, em 2 CPUs: o total foi 7,7 s com threads de plataforma e 4,5 s com virtuais, porque 200 threads disputando 2 CPUs também têm um custo. Ainda assim, metade das requisições esperou mais de 2 segundos. Para cálculo, o que ajuda é limitar a concorrência, ou mais CPU.

### O que verificar antes de ligar

- **`synchronized`.** Até o Java 23, esperar dentro de um bloco `synchronized` prendia a thread do sistema operacional. O Java 24 resolveu (JEP 491). No Java 21, verifique as suas bibliotecas.
- **`ThreadLocal` com objetos grandes.** Com 200 threads eram 200 cópias. Agora podem ser milhares.
- **Não faça pool de virtual threads.** Elas são baratas de criar, e feitas para serem usadas uma vez.

### O desligamento

A cada deploy, o orquestrador envia um `SIGTERM`. Uma requisição de 3 segundos estava em andamento:

| Configuração | A requisição em andamento |
|---|---|
| padrão (`server.shutdown=graceful`) | 200, depois de 3 s |
| `server.shutdown=immediate` | conexão fechada |
| graceful, limite de 1 s | conexão fechada depois de 1 s |

Por padrão, o Tomcat deixa de aceitar conexões novas e espera as atuais, por até 30 segundos:

```properties
spring.lifecycle.timeout-per-shutdown-phase=30s
```

As conexões novas foram recusadas assim que o desligamento começou. No Kubernetes, o pod ainda recebe tráfego por alguns instantes depois do sinal, até todos saberem que ele está saindo. Por isso se usa uma pausa curta antes do `SIGTERM`, e por isso o limite total precisa ser maior que a soma:

```yaml
spec:
  terminationGracePeriodSeconds: 45     # mais que 5 + 30
  containers:
    - name: app
      lifecycle:
        preStop:
          sleep: { seconds: 5 }
```

Depois de `terminationGracePeriodSeconds` vem o `SIGKILL`, e nada na aplicação roda.

### A tarefa em segundo plano que some

Um endpoint iniciou uma tarefa `@Async` de 4 segundos e respondeu. O `SIGTERM` chegou 1 segundo depois:

| Threads | A tarefa |
|---|---|
| de plataforma | terminou |
| virtuais | **sumiu**, sem nenhuma linha no log |
| virtuais, com `await-termination` | terminou |

Com threads de plataforma, o desligamento esperou o executor. Com as virtuais, por padrão, não. Ligar as virtual threads tira uma garantia que ninguém tinha percebido. Para tê-la de volta:

```properties
spring.task.execution.shutdown.await-termination=true
spring.task.execution.shutdown.await-termination-period=20s
```

Isso cobre um desligamento planejado. Uma tarefa que não pode ser perdida precisa estar no banco ou em uma fila, porque uma queda não avisa.

## Trade-offs

- **Virtual ou reativo.** As virtual threads dão capacidade parecida para código que espera, com código comum, um stack trace legível e um depurador. O reativo ainda faz sentido para fluxos de dados com backpressure.
- **Mais concorrência usa mais memória.** 2.000 requisições em andamento são 2.000 corpos e conjuntos de objetos na memória. O limite anterior também protegia disso.
- **Um limite de desligamento longo atrasa o deploy.** Com 30 s e 10 instâncias trocadas uma a uma, podem ser 5 minutos. Olhe a requisição legítima mais lenta e deixe uma folga.
- **Teste o desligamento.** Envie um `SIGTERM` com uma requisição em andamento. É um teste de 10 segundos, e mostra o que a configuração faz de verdade:
  ```bash
  curl "http://localhost:8080/slow" & sleep 1; docker stop app; wait
  ```

## Documentation Links

- [Why Events Are a Bad Idea for High-concurrency Servers (von Behren, Condit e Brewer, HotOS 2003)](https://www.usenix.org/conference/hotos-ix/why-events-are-bad-idea-high-concurrency-servers) - paper
- [A Proof for the Queuing Formula: L = λW (John Little, Operations Research, 1961)](https://doi.org/10.1287/opre.9.3.383) - paper
- [JEP 444: Virtual Threads](https://openjdk.org/jeps/444) - doc
- [JEP 491: Synchronize Virtual Threads without Pinning](https://openjdk.org/jeps/491) - doc
- [Spring Boot Reference: Graceful Shutdown](https://docs.spring.io/spring-boot/reference/web/graceful-shutdown.html) - doc
- [Spring Boot Reference: Task Execution and Scheduling](https://docs.spring.io/spring-boot/reference/features/task-execution-and-scheduling.html) - doc
- [Kubernetes: Pod Lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/) - doc
