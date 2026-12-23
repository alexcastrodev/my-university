---
version: 1.0
updatedAt: 2026-12-23
title: "Tarefas agendadas com várias instâncias"
summary: "Com três instâncias, uma tarefa @Scheduled rodou 15 vezes em vez de 5. Uma trava com validade no banco, por que ela não dispensa repetir sem estrago, e a thread única que atrasou uma tarefa de 250 ms em 3 segundos."
---
## Objective

Rodar uma tarefa periódica **uma vez**, mesmo com três instâncias da aplicação, e sem que uma tarefa lenta segure as outras. O `@Scheduled` resolve o horário, mas não sabe nada das outras instâncias.

## Use Cases

- Relatório diário, limpeza de dados antigos, sincronização com um parceiro.
- O e-mail que os clientes passaram a receber três vezes depois que a aplicação foi escalada.
- Uma tarefa frequente que às vezes simplesmente não roda na hora.

## Deep Dive

### O básico

```java
@Configuration
@EnableScheduling
class SchedulingConfig { }

@Scheduled(cron = "0 0 6 * * *", zone = "Europe/Lisbon")
void dailyReport() { ... }

@Scheduled(fixedDelay = 5, timeUnit = TimeUnit.SECONDS)
void sendPending() { ... }
```

- **`fixedRate`**: um início a cada N, contando do **início** anterior.
- **`fixedDelay`**: N depois do **fim** anterior. É o mais seguro para trabalho de duração variável.
- **`cron`**: pelo relógio. Escreva a `zone`: contêineres normalmente rodam em UTC.

### Três instâncias, três execuções

Uma tarefa a cada segundo, por 5 segundos, em 3 instâncias:

| | Execuções |
|---|---|
| só `@Scheduled` | **15** |
| com uma trava no banco | **5** |

### Uma trava com validade

```sql
CREATE TABLE job_lock (name text PRIMARY KEY, locked_until timestamptz NOT NULL);
INSERT INTO job_lock VALUES ('report', '2000-01-01');
```

```java
@Scheduled(cron = "0 0 6 * * *", zone = "Europe/Lisbon")
void dailyReport() {
    int got = db.sql("""
        UPDATE job_lock SET locked_until = now() + interval '30 minutes'
        WHERE name = 'report' AND locked_until < now()""").update();
    if (got == 1) report.generate();
}
```

O `UPDATE` é atômico: só uma instância muda a linha. A validade existe porque o dono pode morrer sem soltar.

A biblioteca **ShedLock** faz isso com uma anotação, e aceita vários bancos:

```java
@SchedulerLock(name = "report", lockAtMostFor = "30m", lockAtLeastFor = "1m")
```

- **`lockAtMostFor`**: maior que a pior duração. Se a tarefa demora mais, outra instância começa com a primeira ainda rodando.
- **`lockAtLeastFor`**: evita que uma tarefa rápida rode duas vezes porque os relógios das máquinas são diferentes.

### A trava não é uma garantia

Ela reduz a repetição, mas não a torna impossível: uma pausa longa da JVM, e a trava vence no meio. E se a instância morre no meio do trabalho, ninguém continua até o próximo horário.

Escreva a tarefa para poder ser **repetida sem estrago**: marque o que já foi feito, linha por linha, e processe só o que falta.

```sql
SELECT id FROM invoice WHERE sent_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED;
```

Com isso as instâncias podem até trabalhar juntas, e a trava fica desnecessária (veja `postgresql-job-queue-with-skip-locked`).

### Há uma só thread

Todos os métodos `@Scheduled` dividem **uma thread** por padrão. Com uma tarefa de 2,9 s ao lado de outra de 250 ms:

| | Maior tempo sem a rápida rodar |
|---|---|
| uma thread | **2.991 ms** |
| pool de 4 | 255 ms |

Depois do atraso, `fixedRate` roda várias vezes seguidas para compensar, o que pode ser pior do que ter perdido as execuções.

```properties
spring.task.scheduling.pool.size=4
# ou, com virtual threads:
spring.threads.virtual.enabled=true
```

A mesma tarefa não se sobrepõe a si mesma: `fixedRate` e `cron` esperam a execução anterior.

### Os erros somem no log

Uma tarefa que lança exceção continua agendada: no teste, rodou 12 vezes, falhando as 12. O Spring registra no log, e ninguém lê. Pior é a tarefa que **parou** de rodar, que não gera log.

Registre a hora do último sucesso e crie um alerta para quando ela ficar velha:

```java
Gauge.builder("report.last.success", lastSuccess, AtomicLong::get).register(registry);
```

### Desligando nos testes

```java
@Configuration
@EnableScheduling
@ConditionalOnProperty(name = "app.scheduling.enabled", matchIfMissing = true)
class SchedulingConfig { }
```

Teste o método chamando direto. Não espere o relógio.

## Trade-offs

- **`CronJob` do Kubernetes** ou um processo separado tiram o trabalho da aplicação web: memória própria, log próprio, e o deploy não os interrompe. Em troca, há mais uma coisa para publicar.
- **O Quartz** guarda os agendamentos no banco, com histórico e recuperação. Vale quando são os usuários que criam os agendamentos.
- **Um horário redondo concentra a carga.** Todo mundo à meia-noite. Escolha 3h17.
- **Horário de verão**: uma tarefa às 2h30 pode não rodar em um dia, ou rodar duas vezes em outro. Evite o período entre 1h e 3h, ou use UTC.
- **Para etapas, repetição e reinício de onde parou**, use Spring Batch.

## Documentation Links

- [Spring Framework: Task Execution and Scheduling](https://docs.spring.io/spring-framework/reference/integration/scheduling.html) - doc
- [ShedLock](https://github.com/lukas-krecan/ShedLock) - doc
