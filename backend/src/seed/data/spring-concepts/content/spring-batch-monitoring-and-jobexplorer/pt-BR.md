---
version: 1.1
updatedAt: 2026-12-24
title: Monitorando Jobs do Spring Batch: JobExplorer, JobOperator e o Schema de Metadados
summary: Três consultas SQL que revelam jobs que não rodaram, itens pulados e execuções presas, e as métricas do Spring Batch que o Spring Boot publica.
---
## Objective

O pior problema de um job não é o erro: é **não rodar e ninguém perceber**. O Spring Batch já guarda o histórico completo no banco. Esta lição mostra as três consultas que respondem quase tudo e as métricas que o Spring Boot publica.

## Use Cases

- Receber um alerta quando a importação diária não aconteceu.
- Descobrir quantos itens foram pulados ontem.
- Ver em um gráfico se um job está ficando mais lento.

## Deep Dive

Testei as consultas com PostgreSQL 17 e as métricas com Spring Boot 4.2 e Spring Batch 6.1.

### 1. Qual job não termina bem há mais de um dia?

```sql
select i.job_name, max(e.end_time) as last_success
from batch_job_instance i
join batch_job_execution e on e.job_instance_id = i.job_instance_id
where e.status = 'COMPLETED'
group by i.job_name
having max(e.end_time) < now() - interval '26 hours';
```

Este é o alerta mais importante. Ele cobre o erro, o servidor que estava desligado e o agendamento que alguém removeu. Uso 26 horas, e não 24, para tolerar um dia mais lento. Um job que **nunca** terminou não aparece: coloque-o em uma lista de jobs esperados.

### 2. O que aconteceu nas últimas execuções?

```sql
select step_name, status, read_count, write_count, filter_count,
       read_skip_count + process_skip_count + write_skip_count as skipped,
       end_time - start_time as duration
from batch_step_execution
order by step_execution_id desc
limit 20;
```

Confira se lidos = gravados + filtrados + pulados. O texto do erro está em `exit_message`, cortado em 2.500 caracteres.

### 3. Algum job está preso?

```sql
select job_execution_id, start_time
from batch_job_execution
where status in ('STARTING', 'STARTED') and start_time < now() - interval '2 hours';
```

Ele pode estar lento, ou o processo pode ter morrido. No segundo caso, veja `spring-batch-restart-and-recovery`.

### O mesmo em Java

O `JobRepository` também lê o histórico:

```java
JobInstance last = jobRepository.getLastJobInstance("importProducts");
JobExecution execution = jobRepository.getLastJobExecution(last);
```

O `JobExplorer`, que aparece nos livros, está depreciado desde a versão 6.0. O `JobRepository` faz o trabalho dele.

### Métricas

Com `spring-boot-starter-actuator` e `micrometer-registry-prometheus`, estas aparecem em `/actuator/prometheus`:

| Métrica | O que mede |
|---|---|
| `spring_batch_job_seconds` | duração de cada job, com o status |
| `spring_batch_step_seconds` | duração de cada step |
| `spring_batch_item_read_seconds`, `spring_batch_item_process_seconds` | cada item |
| `spring_batch_chunk_write_seconds` | cada gravação |

**O job e os steps precisam ser beans.** No meu teste, um job criado dentro de um método publicou só a quantidade de inícios. Com `@Bean`, todas apareceram.

### Um processo que termina não espera o Prometheus

O Prometheus visita a aplicação de tempos em tempos. Um job de 20 segundos, iniciado com `java -jar`, termina antes da visita. Para esse tipo, use as consultas acima ou envie as métricas por OTLP, em que é a aplicação que envia.

## Trade-offs

- **O alerta precisa morar fora do job.** Se o servidor está desligado, o listener que enviaria o e-mail também está.
- **O histórico cresce para sempre.** Apague execuções antigas com o job agendado de `spring-batch-job-repository-database-configuration`.
- **A métrica de cada item tem um custo.** Em um job de milhões de itens, meça a diferença antes de deixá-la ligada.
- **O Spring Batch Admin e o console JMX dos livros foram abandonados.** Hoje, use o banco e uma ferramenta de gráficos como o Grafana.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 12, "Monitoring jobs", sections 12.1-12.3 & 12.5, "Accessing batch execution data" … "Monitoring with JMX", p. 348-372 — doc
- [Spring Batch Reference — Monitoring and metrics (Micrometer timers, since 4.2)](https://docs.spring.io/spring-batch/reference/spring-batch-observability/micrometer.html) — doc
- [Spring Batch Reference — What's New in Spring Batch 6 (JobRepository now extends JobExplorer)](https://docs.spring.io/spring-batch/reference/whatsnew.html) — doc
- [Spring Batch 6.0 Migration Guide — JobExplorer consolidated into JobRepository](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
- [Spring Cloud Data Flow (modern dashboard replacing Spring Batch Admin)](https://dataflow.spring.io/) — doc
