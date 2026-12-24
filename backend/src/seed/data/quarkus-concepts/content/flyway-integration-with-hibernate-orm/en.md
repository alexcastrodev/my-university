---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

In production, Hibernate [should not change your tables](schema-management-dev-mode-vs-production-mode). Who does this is **Flyway**: you write the changes in numbered SQL files, and it runs the ones that are missing, in order.

```properties
quarkus.flyway.migrate-at-start=true
quarkus.hibernate-orm.schema-management.strategy=validate
```

```sql
-- src/main/resources/db/migration/V1__create_product.sql
create table Product (id bigint primary key, name varchar(255));
```

When the application starts, Flyway updates the database, and then Hibernate checks whether everything matches the classes. If not, it does not start.

This lesson shows this in operation, and the two errors that you will certainly see.

## Use Cases

- Taking a new column to production along with the code.
- Having all the environments with the same database.
- Starting to use Flyway in an old project.

## Deep Dive

I ran everything with Quarkus 4.0 and PostgreSQL 18. You need the `quarkus-flyway` extension, and `flyway-database-postgresql`.

### The first and the second time

```text
1st: Successfully applied 1 migration to schema "public", now at version v1
2nd: Schema "public" is up to date. No migration necessary.
```

It knows because it keeps a table, `flyway_schema_history`, with what has already run.

### Never change a file that has already run

I changed `varchar(255)` to `varchar(200)` in V1, and started again:

```text
Migration checksum mismatch for migration version 1
```

Flyway keeps a kind of fingerprint of each file. The change would never get to the database, because V1 has already run there. To change something, create a **new** file:

```sql
-- V2__rename_name_to_title.sql
alter table Product rename column name to title;
```

The data is kept, because it is a real rename: the product that I had saved continued there.

### In a database that already existed

The tables are there, but Flyway has never run:

```text
Found non-empty schema(s) "public" but no schema history table.
```

Turn this on, only the first time:

```properties
quarkus.flyway.baseline-on-migrate=true
```

Careful: it considers the database as being at version 1, and **skips your V1**. In my test, it said "No migration necessary". So V1 needs to be a portrait of what already existed, and what is new starts at V2.

### Writing the first file

You do not need to write everything by hand. In development mode, the Dev UI (at `/q/dev`) has a button that creates the first migration from your classes. Read the file before saving it. I did not test this button.

## Trade-offs

- **Migrating when starting is simple**: with several copies going up together, Flyway uses a lock, and one waits for the other. For slow migrations, prefer running it as a separate step of the deploy.
- **Two versions of the application at the same time**: during the deploy, the old one still uses the old column. Instead of renaming, create the new one, copy, and delete the old one in the next deploy.
- **There is no going back**: to undo, write another migration. Have a backup.
- **A large table may stop**: some changes lock the whole table. Test with an amount similar to that of production.

## Documentation Links

- [Hibernate ORM guide — Flyway integration](https://quarkus.io/guides/hibernate-orm) — source guide covering the Dev UI migration generation workflow and multitenancy schema-management interaction.
- [Quarkus Flyway guide](https://quarkus.io/guides/flyway) — dedicated documentation for `quarkus.flyway.*` configuration properties.
