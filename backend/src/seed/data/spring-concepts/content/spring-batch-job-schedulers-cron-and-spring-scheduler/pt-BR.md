---
version: 1.1
updatedAt: 2026-12-24
title: Disparando Jobs do Spring Batch — cron vs. o Spring Scheduler
summary: Como escolher entre cron, CronJob do Kubernetes e @Scheduled para rodar um job, por que uma tarefa lenta atrasa as outras por padrão e o que acontece com vários servidores.
---
## Objective

O Spring Batch não decide **quando** um job roda. Quem decide é algo de fora: o `cron`, o Kubernetes ou o `@Scheduled` dentro da aplicação. Esta lição compara as opções e mostra os problemas da última quando há mais de uma tarefa ou mais de um servidor.

## Use Cases

- Importar um arquivo todo dia às 4 da manhã.
- Escolher entre um processo separado e a aplicação que já está rodando.
- Impedir que um job lento atrase os outros.

## Deep Dive

### Qual escolher

| | `cron` ou `CronJob` do Kubernetes | `@Scheduled` |
|---|---|---|
| Onde roda | um processo novo a cada vez | na aplicação que já está rodando |
| Início | lento: inicia tudo | imediato |
| Vários servidores | roda uma vez | **roda uma vez em cada servidor** |
| Aplicação parada na hora | roda mesmo assim | não roda, e ninguém avisa |
| Memória | só do job | dividida com a aplicação |

Para um job diário, prefira o primeiro. Use o segundo para tarefas pequenas e frequentes.

### Fora da aplicação: Kubernetes

```yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: import-products
spec:
  schedule: "0 4 * * *"
  timeZone: Europe/Lisbon
  concurrencyPolicy: Forbid
  jobTemplate:
    spec:
      backoffLimit: 2
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: import
              image: registry.example.com/import:1.0
```

- **`concurrencyPolicy: Forbid`** não inicia um novo enquanto o anterior está rodando.
- **`backoffLimit`** tenta de novo depois de uma falha. Para isso, a aplicação precisa sair com um código de erro (veja `spring-batch-command-line-launching`).

Com o `cron` do Linux, a linha roda o mesmo `java -jar`.

### Dentro da aplicação: `@Scheduled`

```java
@Component
class ImportSchedule {

  private final JobOperator jobOperator;
  private final Job importProducts;

  ImportSchedule(JobOperator jobOperator, Job importProducts) {
    this.jobOperator = jobOperator;
    this.importProducts = importProducts;
  }

  @Scheduled(cron = "0 0 4 * * *", zone = "Europe/Lisbon")
  void run() throws Exception {
    jobOperator.start(importProducts, new JobParametersBuilder()
        .addLocalDate("date", LocalDate.now())
        .toJobParameters());
  }
}
```

Coloque `@EnableScheduling` em uma classe de configuração. O primeiro campo da expressão são os **segundos**, que não existem no `cron` do Linux.

A data como parâmetro ajuda: se o método rodar duas vezes no mesmo dia, a segunda recebe `JobInstanceAlreadyCompleteException`.

### Uma tarefa lenta atrasa as outras

Por padrão, o Spring Boot usa **uma thread** para todas as tarefas agendadas. Testei, por 5 segundos, uma tarefa que leva 3 segundos e uma curta. As duas estavam configuradas para rodar a cada segundo:

| Configuração | Tarefa curta | Tarefa lenta |
|---|---|---|
| padrão | 2 vezes | 2 vezes |
| `spring.threads.virtual.enabled=true` | 6 vezes | 6 vezes, **uma em cima da outra** |

- **No padrão,** a curta esperou a lenta. Aumente o número de threads com `spring.task.scheduling.pool.size`.
- **Com virtual threads,** ninguém espera, mas a lenta começa de novo antes de terminar. Se isso for um problema, use `fixedDelay`, que conta a partir do fim da anterior.

### Vários servidores

Com três servidores, o `@Scheduled` dispara nos três. Na primeira execução, o banco só deixa um rodar. Em um reinício, não. Veja a trava em `spring-batch-job-repository-database-configuration`.

## Trade-offs

- **Monitore o job que não rodou.** Nenhuma opção avisa sozinha. Crie um alerta como "nenhum sucesso desde ontem".
- **Evite a hora da mudança do relógio.** Em muitos países, entre 1 e 3 da manhã, um horário pode acontecer duas vezes ou não acontecer. Declare sempre o fuso horário.
- **O `LocalDate.now()` dificulta repetir um dia.** Para importar de novo o arquivo de ontem, você precisa de outra forma de iniciar o job com a data desejada.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 4, "Running batch jobs", section 4.3, "Job schedulers", p. 98-104 — doc
- [Spring Framework Reference — Task Execution and Scheduling](https://docs.spring.io/spring-framework/reference/integration/scheduling.html) — doc
- [Spring Batch Reference — Running a Job from the Command Line](https://docs.spring.io/spring-batch/reference/job/running.html) — doc
- [Kubernetes Documentation — CronJob](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/) — doc
