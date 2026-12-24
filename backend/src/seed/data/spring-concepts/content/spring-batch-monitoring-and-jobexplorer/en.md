---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The worst problem of a job is not the error: it is **not running and nobody noticing**. Spring Batch already keeps the complete history in the database. This lesson shows the three queries that answer almost everything, and the metrics that Spring Boot publishes.

## Use Cases

- Receive an alert when the daily import did not happen.
- Discover how many items were skipped yesterday.
- See in a chart if a job is getting slower.

## Deep Dive

I tested the queries with PostgreSQL 17, and the metrics with Spring Boot 4.2 and Spring Batch 6.1.

### 1. Which job has not finished well for more than a day?

```sql
select i.job_name, max(e.end_time) as last_success
from batch_job_instance i
join batch_job_execution e on e.job_instance_id = i.job_instance_id
where e.status = 'COMPLETED'
group by i.job_name
having max(e.end_time) < now() - interval '26 hours';
```

This is the most important alert. It covers the error, the server that was off and the schedule that someone removed. I use 26 hours, and not 24, to tolerate a slower day. A job that has **never** finished does not appear: put it in a list of expected jobs.

### 2. What happened in the last executions?

```sql
select step_name, status, read_count, write_count, filter_count,
       read_skip_count + process_skip_count + write_skip_count as skipped,
       end_time - start_time as duration
from batch_step_execution
order by step_execution_id desc
limit 20;
```

Check if read = written + filtered + skipped. The text of the error is in `exit_message`, cut at 2,500 characters.

### 3. Is any job stuck?

```sql
select job_execution_id, start_time
from batch_job_execution
where status in ('STARTING', 'STARTED') and start_time < now() - interval '2 hours';
```

It may be slow, or its process may have died. In the second case, see `spring-batch-restart-and-recovery`.

### The same in Java

`JobRepository` also reads the history:

```java
JobInstance last = jobRepository.getLastJobInstance("importProducts");
JobExecution execution = jobRepository.getLastJobExecution(last);
```

`JobExplorer`, which appears in the books, has been deprecated since version 6.0. `JobRepository` does its work.

### Metrics

With `spring-boot-starter-actuator` and `micrometer-registry-prometheus`, these appear in `/actuator/prometheus`:

| Metric | What it measures |
|---|---|
| `spring_batch_job_seconds` | duration of each job, with the status |
| `spring_batch_step_seconds` | duration of each step |
| `spring_batch_item_read_seconds`, `spring_batch_item_process_seconds` | each item |
| `spring_batch_chunk_write_seconds` | each write |

**The job and the steps must be beans.** In my test, a job created inside a method published only the number of launches. With `@Bean`, all of them appeared.

### A process that ends does not wait for Prometheus

Prometheus visits the application from time to time. A job of 20 seconds, started with `java -jar`, finishes before the visit. For this type, use the queries above, or send the metrics by OTLP, in which the application is the one that sends.

## Trade-offs

- **The alert must live outside the job.** If the server is off, the listener that would send the e-mail is off too.
- **The history grows forever.** Delete old executions with the scheduled job of `spring-batch-job-repository-database-configuration`.
- **The metric of each item has a cost.** In a job of millions of items, measure the difference before you leave it on.
- **Spring Batch Admin and the JMX console of the books are abandoned.** Today, use the database and a chart tool such as Grafana.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 12, "Monitoring jobs", sections 12.1-12.3 & 12.5, "Accessing batch execution data" … "Monitoring with JMX", p. 348-372 — doc
- [Spring Batch Reference — Monitoring and metrics (Micrometer timers, since 4.2)](https://docs.spring.io/spring-batch/reference/spring-batch-observability/micrometer.html) — doc
- [Spring Batch Reference — What's New in Spring Batch 6 (JobRepository now extends JobExplorer)](https://docs.spring.io/spring-batch/reference/whatsnew.html) — doc
- [Spring Batch 6.0 Migration Guide — JobExplorer consolidated into JobRepository](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
- [Spring Cloud Data Flow (modern dashboard replacing Spring Batch Admin)](https://dataflow.spring.io/) — doc
