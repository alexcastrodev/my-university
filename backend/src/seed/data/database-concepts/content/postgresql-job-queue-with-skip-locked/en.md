---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Use a PostgreSQL table as a job queue, with several workers and no job done twice at the same time. Three words of SQL, `FOR UPDATE SKIP LOCKED`, separate a correct queue from one that repeats work or stands still.

## Use Cases

- Sending e-mails, generating files or calling an external API outside the request.
- Creating the job **in the same transaction** as the order, so that one does not exist without the other.
- Avoiding a message broker while the volume does not ask for one.

## Deep Dive

### The table

```sql
CREATE TABLE jobs (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payload    jsonb NOT NULL,
    run_at     timestamptz NOT NULL DEFAULT now(),
    attempts   int NOT NULL DEFAULT 0,
    done_at    timestamptz
);
CREATE INDEX jobs_pending ON jobs (run_at, id) WHERE done_at IS NULL;
```

The partial index only has the pending jobs, so it stays small even with millions of finished ones.

### Three ways of taking the next job

All of them do `SELECT ... WHERE done_at IS NULL ORDER BY id LIMIT 1`. Only the end changes. Eight workers, 5 ms of work per job, 8 seconds:

| End of the query | Executions | Different jobs | Repetitions |
|---|---|---|---|
| nothing | 10,547 | 1,336 | the same job up to **8 times** |
| `FOR UPDATE` | 1,274 | 1,274 | none |
| **`FOR UPDATE SKIP LOCKED`** | **10,194** | **10,194** | none |

- **Without a lock**, the eight read the same first row and all of them do the work.
- **With `FOR UPDATE`**, it is correct, but the eight wait for the same row. When it is released, it is already done, and they return with nothing. Eight workers produce about as much as one.
- **With `SKIP LOCKED`**, each one skips the rows that others hold and takes the next free one.

### The worker

```sql
BEGIN;
SELECT id, payload FROM jobs
WHERE done_at IS NULL AND run_at <= now()
ORDER BY run_at, id
LIMIT 1
FOR UPDATE SKIP LOCKED;
-- do the work
UPDATE jobs SET done_at = now() WHERE id = $1;
COMMIT;
```

If the worker dies, the connection falls, PostgreSQL undoes the transaction and the job becomes free again. There is no "stuck job" to look for.

The execution is **at least once**: the worker may finish the work and die before the `COMMIT`. The work needs to be idempotent (see `idempotency`).

### Long jobs: do not keep the transaction open

An open transaction occupies a connection and prevents the cleaning of dead rows in the entire database. If the work takes more than a few seconds, take the job with a deadline and close the transaction:

```sql
UPDATE jobs SET run_at = now() + interval '5 minutes', attempts = attempts + 1
WHERE id = (
    SELECT id FROM jobs
    WHERE done_at IS NULL AND run_at <= now()
    ORDER BY run_at, id LIMIT 1
    FOR UPDATE SKIP LOCKED)
RETURNING id, payload, attempts;
```

The job becomes invisible for 5 minutes. If nobody finishes it, it comes back by itself. If the work takes longer than the deadline, another worker will start it, so renew the deadline during the work.

### Errors and retries

```sql
UPDATE jobs
SET run_at = now() + interval '10 seconds' * power(2, attempts)
WHERE id = $1;
```

After some attempts, move the job to a table of failures and send an alert. Without this limit, a job that always fails occupies the workers forever.

### Being notified instead of asking

`LISTEN` and `NOTIFY` wake the worker when a job arrives. The notification is lost if nobody is listening, so keep also a query from time to time. `LISTEN` does not work through PgBouncer in transaction mode.

### Cleaning

Each finished job is a row that was updated: work for the VACUUM. Delete the old ones in batches, or partition by day and discard the entire partition (see `postgresql-table-partitioning`).

### Ready libraries

In Java, JobRunr and db-scheduler use this technique. In Ruby, Solid Queue. In Node, pg-boss and Graphile Worker. Use one of them in production: they have already solved the renewal, the retries and the panel.

## Trade-offs

- **It is one system less to operate**, and the job is born in the same transaction as the data. This is the strongest argument in favor.
- **It competes with your data** for connections, disk and VACUUM. For tens of thousands of messages per second, or several consumers of the same event, use a broker (see `message-brokers-queues-vs-logs`).
- **There is no strict order.** With `SKIP LOCKED`, job 2 can finish before job 1. If the order per customer matters, a lock per customer is necessary.
- **It is not for reports.** The query skips rows on purpose, so its result is incomplete by definition.

## Documentation Links

- [PostgreSQL 18: SELECT, The Locking Clause](https://www.postgresql.org/docs/18/sql-select.html) - doc
- [PostgreSQL 18: Explicit Locking](https://www.postgresql.org/docs/18/explicit-locking.html) - doc
