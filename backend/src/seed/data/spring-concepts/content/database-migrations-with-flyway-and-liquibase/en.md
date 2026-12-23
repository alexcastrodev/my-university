---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

The code of an application is versioned, and its database schema needs to be too. Flyway and Liquibase keep the changes as files in the repository, apply the missing ones at startup, and record in the database what has been applied. That part is easy. The difficult part is changing a table while the application is in use, with the old version still running next to the new one.

Google published how it does this in F1, the database of its advertising system. Many common schema changes can corrupt data when servers change version at different times, and the way out is to split each change into steps, such that no server is ever more than **one schema version** behind. A rolling deploy with three instances has the same problem, and the same solution.

Everything here was measured with Spring Boot 4.2.1, Flyway 12.11, Liquibase 5.0 and PostgreSQL 18, on a table with 3 million rows.

## Use Cases

- **Creating the same schema everywhere**: a developer's machine, tests, production.
- **Deploying without stopping**, with two versions of the code on the same database.
- **Changing a large table** without freezing those who use it.
- **Knowing what has already been applied** in each environment, and when.

## Deep Dive

### Flyway in three steps

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-flyway</artifactId>
</dependency>
<dependency>
    <groupId>org.flywaydb</groupId>
    <artifactId>flyway-database-postgresql</artifactId>
</dependency>
```

```sql
-- src/main/resources/db/migration/V1__create_customer.sql
create table customer (id bigint generated always as identity primary key, name text not null);
```

At startup, before JPA, the missing files are applied in order and recorded in `flyway_schema_history`. Tell Hibernate to only check, never change:

```properties
spring.jpa.hibernate.ddl-auto=validate
```

Two instances started together did not conflict. One applied the two migrations, the other waited, found the schema in version 2, and carried on.

### An applied migration does not change

After V1 had been applied, its file was edited:

```
Migration checksum mismatch for migration version 1
-> Applied to database : -562794740
-> Resolved locally    : 20037293
```

The application does not start, and it is right not to: from there on, a new database and the production one would be different. To correct something, write a new migration.

### Two branches, one order

V5 was applied. Then V4 arrived, from a branch that took longer to merge:

```
Detected resolved migration not applied to database: 4.
```

With `spring.flyway.out-of-order=true` it is applied, marked `[out of order]`. It is simpler to avoid the collision, using a timestamp as the version: `V20261223_1430__add_email.sql`.

### A failure halfway

A migration with two statements failed on the second. In PostgreSQL the DDL is transactional, so the first was undone (`Changes successfully rolled back`), and the history stayed at version 2. In MySQL, each DDL statement commits by itself, and the result would be half a migration. There, use one statement per file.

### What each change costs

| Change, 3 million rows | Time |
|---|---|
| add a nullable column | 2 ms |
| add `not null default 'x'` | 2 ms |
| add `not null default gen_random_uuid()` | **3,654 ms** |
| change the type from `numeric` to `text` | **1,893 ms** |
| `set not null` | 249 ms |
| foreign key | 324 ms |
| foreign key `not valid`, then `validate` | 2 ms + 179 ms |
| update every row in one command | **42,489 ms** |

A constant default is stored once, in the catalog. One that is computed per row rewrites the table. While it does so, nobody reads or writes.

### An index without stopping writes

| Command | Creation | An `insert` made meanwhile |
|---|---|---|
| `create index` | 1,260 ms | waited **1,098 ms** |
| `create index concurrently` | 1,891 ms | 2 ms |

`concurrently` takes longer and does not block. It cannot run in a transaction, and Flyway notices that by itself. Even so, with the default configuration, the migration **never finished**. PostgreSQL showed why:

```
 pid | state               | blocked_by | query
 430 | idle in transaction | {}         | SELECT COUNT(*) FROM pg_namespace ...
 431 | active              | {430}      | create index concurrently ix_email ...
```

Connection 430 is Flyway's own, holding its lock in an open transaction. The index creation waits for old transactions to end, and that one only ends after the index. The fix is to use a session lock:

```properties
spring.flyway.postgresql.transactional-lock=false
```

With it, the same migration took milliseconds. If a concurrent creation fails halfway, it leaves an invalid index, which has to be dropped before trying again.

### The lock queue

The fastest change on the list can still stop the application. A report was reading the table in a 4 second transaction. An `alter table add column` arrived and had to wait for it. A simple `select` by primary key arrived next:

| | Time |
|---|---|
| the `alter table` | 3,300 ms |
| the `select` behind it | **2,782 ms** |

The `select` does not conflict with the report. It conflicts with the `alter`, which is ahead in the queue. With a long transaction in progress, a 2 ms change becomes an outage. Set a limit in the migration:

```sql
set local lock_timeout = '500ms';
alter table orders add column e text;
```

Now the `alter` gave up in 504 ms with `canceling statement due to lock timeout`, and the reads went on. The deploy fails, and you try again. That is much better than stopping everybody.

### Expand and contract

Renaming `name` to `full_name` with one command breaks the old instances that are still running. In steps, each one a deploy:

1. **Expand:** create `full_name`, nullable. The old code does not notice.
2. The new code writes both columns and reads the old one.
3. **Backfill** the old rows, in batches of a few thousand, outside the startup migration.
4. The code reads the new one, and still writes both.
5. The code stops using `name`.
6. **Contract:** drop `name`.

At each step, two consecutive versions of the code work with the schema. That is the rule from F1. It is tiring, so keep it for changes that need it: removing and renaming. Adding needs only one step.

### And Liquibase?

It solves the same problem, with changes grouped in a changelog, in SQL, XML, YAML or JSON:

```sql
--liquibase formatted sql
--changeset ana:2
alter table customer add column email text;
--rollback alter table customer drop column email;
```

A practical difference showed up when the process was killed in the middle of a migration:

| | What happened on the next start |
|---|---|
| Flyway | applied the pending migration and started |
| Liquibase | was still at `Waiting for changelog lock....` after 25 s |

Flyway's lock belongs to the connection, and disappears with it. Liquibase's is a row in `databasechangeloglock`, which stayed with `locked = true`. After making sure that nobody is migrating, release it with the `liquibase release-locks` command. This happens when an orchestrator kills an instance that takes too long to start.

## Trade-offs

- **At startup or in a separate step.** At startup is simple and cannot be forgotten. A long migration delays the application until the orchestrator kills it. With several instances or large tables, run it as a job before the deploy.
- **The application needs less permission than the migration.** In a separate step, only the job has a user that can execute DDL.
- **Rollback of a schema is not rollback of data.** Dropping a column does not bring back what was in it. In production, plan to go forward with another migration, and test restoring the backup.
- **Flyway or Liquibase.** Flyway is plain SQL and little to learn. Liquibase offers declared rollback, preconditions and support for several databases with the same file. Choose one and do not mix them.
- **`ddl-auto=update` is not a substitute.** It never removes nor renames, and leaves no history:
  ```properties
  spring.jpa.hibernate.ddl-auto=update   # only for a throwaway prototype
  ```
- **Test with volume.** Every one of the slow cases above is instantaneous on an empty table.

## Documentation Links

- [Online, Asynchronous Schema Change in F1 (Rae et al., VLDB 2013)](https://doi.org/10.14778/2536222.2536230) - paper
- [Evolutionary Database Design (Pramod Sadalage and Martin Fowler)](https://martinfowler.com/articles/evodb.html) - doc
- [Spring Boot How-to: Database Initialization](https://docs.spring.io/spring-boot/how-to/data-initialization.html) - doc
- [Flyway: PostgreSQL Transactional Lock Setting](https://documentation.red-gate.com/fd/flyway-postgresql-transactional-lock-setting-277579114.html) - doc
- [Liquibase Documentation](https://docs.liquibase.com/) - doc
- [PostgreSQL 18: Explicit Locking](https://www.postgresql.org/docs/18/explicit-locking.html) - doc
