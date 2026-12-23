---
version: 1.0
updatedAt: 2026-12-23
title: "A JVM com limite de CPU em contêineres"
summary: "Com 42% de CPU média, um processo ficou congelado por 89 ms. O limite é uma cota de tempo, não de velocidade. O que a JVM enxerga, como ver os cortes, por que a partida demora e por que o shutdown não roda."
---
## Objective

Entender o que um **limite de CPU** faz com uma JVM: quantas threads ela cria, por que um serviço com 40% de CPU média congela por dezenas de milissegundos, e por que leva segundos para subir. Os limites de memória têm uma lição própria (`managed-runtime-memory-in-containers`, em Kubernetes).

## Use Cases

- O p99 está ruim, mas o gráfico de CPU está longe do limite.
- A aplicação sobe em 1 segundo no laptop e em 10 no cluster.
- Escolher requests e limits de `cpu` para um serviço Java.
- Um deploy que sempre leva 10 segundos a mais e corta requisições no meio.

## Deep Dive

As medições usam o Temurin 25 no Docker, em uma máquina com 14 núcleos.

### Quantas CPUs a JVM enxerga

| Contêiner | `availableProcessors()` | Threads de GC | Threads do JIT |
|---|---|---|---|
| `--cpus=1` | 1 | 1 | 2 |
| `--cpus=2` | 2 | 2 | 2 |
| `--cpus=4` | 4 | 4 | 3 |
| só `--cpu-shares` | **14** | 11 | 4 |

A JVM lê o **limite**, arredondando para cima (1,5 vira 2). Ela ignora o **peso** (`--cpu-shares`, que é o `requests` do Kubernetes). Sem limite, enxerga a máquina inteira.

O número é usado em muitos lugares: GC, JIT, o `commonPool` dos parallel streams, as threads que carregam as virtual threads, e bibliotecas que criam um pool "pelo número de CPUs".

### O limite é uma cota de tempo, não de velocidade

`--cpus=1` não dá a você um núcleo. Dá **100 ms de CPU a cada período de 100 ms**, para gastar em tantos núcleos quantas forem as threads. Oito threads gastam tudo em 12,5 ms, e o kernel para **o processo inteiro** até o próximo período.

Medi com uma thread leve que acorda a cada 1 ms, ao lado de uma rajada de 8 tarefas de 25 ms, duas vezes por segundo:

| Limite | CPU média | Rajada | Maior congelamento |
|---|---|---|---|
| 1 | 42% | 185 ms | **89 ms** |
| 2 | 41% | 81 ms | **60 ms** |
| 4 | 43% | 29 ms | 16 ms |
| nenhum | 43% | 27 ms | 8 ms |

O trabalho foi o mesmo nas quatro linhas, e a média também (em porcentagem de um núcleo). O que mudou foi o congelamento, que atinge tudo: requisições, health checks, e o GC no meio de uma pausa.

Com o mesmo trabalho dividido entre 2 threads em vez de 8, o maior congelamento com 2 CPUs caiu de 60 para **5 ms**.

### Como ver

```bash
cat /sys/fs/cgroup/cpu.stat
# nr_periods 100
# nr_throttled 40        <- em 40 dos 100 períodos, o processo foi parado
# throttled_usec ...
```

No Prometheus, `container_cpu_cfs_throttled_periods_total` dividido por `container_cpu_cfs_periods_total`. A CPU média não mostra o problema: ela esconde os picos.

### O que fazer

1. **Considere não ter limite de CPU.** Com `requests`, o kernel divide pelo peso só quando há disputa, e deixa você usar o que está livre. Depende da política do seu cluster.
2. **Sem limite, diga quantas CPUs usar.** Senão, um pod que pediu 1 CPU em uma máquina de 64 cria dezenas de threads de GC:

   ```
   -XX:ActiveProcessorCount=2
   ```

3. **Com limite, prefira 2 ou mais**, e dimensione os pools pelo limite. Um pool de 200 threads que calculam gasta a cota de uma vez.
4. **Não use `ActiveProcessorCount` maior que o limite.** Com `--cpus=1` e o valor 4, a JVM criou 4 threads de GC para dividir uma CPU.

### Subir é o momento mais caro

A JVM carrega classes, interpreta e compila, tudo ao mesmo tempo. O tempo para compilar e rodar um pequeno arquivo Java:

| Limite | Tempo |
|---|---|
| 0,25 | **3,5 s** |
| 0,5 | 1,3 s |
| 1 | 0,5 s |
| 2 | 0,25 s |
| 4 | 0,25 s |

Com um quarto de CPU, levou 14 vezes mais. Uma aplicação Spring que sobe em 3 s no laptop pode passar do prazo da `livenessProbe`, ser reiniciada, e nunca subir. Use uma `startupProbe`, e reduza o trabalho com um cache AOT (veja `native-image-and-aot-cache-in-spring-boot`).

### Parar: o sinal precisa chegar

Em um deploy, o contêiner recebe `SIGTERM`, e tem 10 s no Docker (30 no Kubernetes) para terminar. O sinal vai para o **processo 1**.

| Script de entrada | Parou em | Saída | `shutdownHook` |
|---|---|---|---|
| `java -jar app.jar` dentro do script | **10,2 s** | 137 (morto) | não rodou |
| `exec java -jar app.jar` | 0,2 s | 143 | rodou |

Sem `exec`, o processo 1 é o shell, que não repassa o sinal. Tudo o que depende de um encerramento limpo se perde: terminar requisições, devolver conexões, fechar consumidores.

```dockerfile
ENTRYPOINT ["java", "-jar", "/app.jar"]    # forma de lista: não há shell
```

## Trade-offs

- **Sem limite, o vizinho pode tomar a CPU ociosa com que você contava.** O desempenho varia mais, e os testes precisam considerar só o `requests`.
- **Com limite, é previsível, mas pior na cauda.** Faz sentido para cobrar ou isolar clientes.
- **Mais réplicas ou mais CPU?** Dois pods de 2 CPUs normalmente respondem melhor que quatro de 1, pelo congelamento e pela partida.
- **Serial GC com 1 CPU não é um erro.** Com uma só thread, o G1 não tem com quem trabalhar em paralelo. Escolha explicitamente e meça.
- **Os números dependem da máquina e do kernel.** Repita na sua antes de decidir.

## Documentation Links

- [Java SE 25: the java command](https://docs.oracle.com/en/java/javase/25/docs/specs/man/java.html) - doc
- [Linux kernel: CFS Bandwidth Control](https://docs.kernel.org/scheduler/sched-bwc.html) - doc
- [Kubernetes: Resource Management for Pods and Containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/) - doc
