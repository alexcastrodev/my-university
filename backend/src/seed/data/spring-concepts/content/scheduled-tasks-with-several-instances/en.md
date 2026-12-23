---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Run a periodic task **once**, even with three instances of the application, and without a slow task holding up the others. `@Scheduled` solves the schedule, but knows nothing about the other instances.

## Use Cases

- Daily report, cleaning of old data, synchronization with a partner.
- The e-mail that customers started to receive three times after the application was scaled.
- A frequent task that sometimes simply does not run on time.

## Deep Dive

### The basics

```java
@Configuration
@EnableScheduling
class SchedulingConfig { }

@Scheduled(cron = "0 0 6 * * *", zone = "Europe/Lisbon")
void dailyReport() { ... }

@Scheduled(fixedDelay = 5, timeUnit = TimeUnit.SECONDS)
void sendPending() { ... }
```

- **`fixedRate`**: one start every N, counting from the previous **start**.
- **`fixedDelay`**: N after the previous **end**. It is the safest for work that varies in duration.
- **`cron`**: by the clock. Write the `zone`: containers normally run in UTC.

### Three instances, three executions

A task every second, for 5 seconds, in 3 instances:

| | Executions |
|---|---|
| only `@Scheduled` | **15** |
| with a lock in the database | **5** |

### A lock with an expiry date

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

The `UPDATE` is atomic: only one instance changes the row. The expiry date exists because the owner may die without releasing.

The library **ShedLock** does this with an annotation, and supports several databases:

```java
@SchedulerLock(name = "report", lockAtMostFor = "30m", lockAtLeastFor = "1m")
```

- **`lockAtMostFor`**: longer than the worst duration. If the task takes longer, another instance begins while the first one is still running.
- **`lockAtLeastFor`**: prevents a fast task from running twice because the clocks of the machines are different.

### The lock is not a guarantee

It reduces the repetition, but does not make it impossible: a long pause of the JVM, and the lock expires in the middle. And if the instance dies in the middle of the work, nobody continues until the next schedule.

Write the task so that it can be **repeated without damage**: mark what was already done, row by row, and process only what is missing.

```sql
SELECT id FROM invoice WHERE sent_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED;
```

With this, the instances can even work together, and the lock becomes unnecessary (see `postgresql-job-queue-with-skip-locked`).

### There is a single thread

All the `@Scheduled` methods share **one thread** by default. With a task of 2.9 s next to another of 250 ms:

| | Longest time without the fast one running |
|---|---|
| one thread | **2,991 ms** |
| pool of 4 | 255 ms |

After the delay, `fixedRate` runs several times in a row to make up for it, which can be worse than having lost them.

```properties
spring.task.scheduling.pool.size=4
# or, with virtual threads:
spring.threads.virtual.enabled=true
```

The same task does not overlap with itself: `fixedRate` and `cron` wait for the previous execution.

### Errors disappear in the log

A task that throws an exception continues to be scheduled: in the test, it ran 12 times, failing 12. Spring records it in the log, and nobody reads it. Worse is the task that **stopped** running, which does not generate a log.

Record the time of the last success and create an alert for when it gets old:

```java
Gauge.builder("report.last.success", lastSuccess, AtomicLong::get).register(registry);
```

### Turning off in tests

```java
@Configuration
@EnableScheduling
@ConditionalOnProperty(name = "app.scheduling.enabled", matchIfMissing = true)
class SchedulingConfig { }
```

Test the method by calling it directly. Do not wait for the clock.

## Trade-offs

- **Kubernetes `CronJob`** or a separate process take the work out of the web application: their own memory, their own log, and the deploy does not interrupt them. In exchange, there is one more thing to deploy.
- **Quartz** saves the schedules in the database, with a history and recovery. It is worth it when users create schedules.
- **A fixed time concentrates the load.** Everybody at midnight. Choose 3:17.
- **Daylight saving time**: a task at 2:30 may not run on one day, or run twice on another. Avoid the period between 1:00 and 3:00, or use UTC.
- **For steps, repetition and restart from where it stopped**, use Spring Batch.

## Documentation Links

- [Spring Framework: Task Execution and Scheduling](https://docs.spring.io/spring-framework/reference/integration/scheduling.html) - doc
- [ShedLock](https://github.com/lukas-krecan/ShedLock) - doc
