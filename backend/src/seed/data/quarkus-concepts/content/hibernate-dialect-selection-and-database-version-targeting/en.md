---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Each database speaks SQL in its own way. The **dialect** is the part of Hibernate that knows these differences. In Quarkus you do not choose it, you only say what the database is:

```properties
quarkus.datasource.db-kind=postgresql
quarkus.datasource.db-version=18
```

The second line is optional, and useful: without it, Hibernate writes SQL for the **oldest** version that it supports, to be safe.

This lesson shows what happens when the version is wrong, and how to solve it.

## Use Cases

- Configuring the database of a new project.
- Understanding the error of version when starting.
- Using a database that Quarkus does not know.

## Deep Dive

I ran this with Quarkus 4.0 and PostgreSQL 18.7.

### If the database is older than you said

I declared version 99. The application did not start:

```text
Persistence unit '<default>' was configured to run with a database version
of at least '99.0.0', but the actual version is '18.7.0'.
```

It is better to fail here than in the middle of an order, with an SQL that the database does not understand. The number is a **minimum**: declaring 17 and using 18 works.

So use the smallest version among all your environments. If production is still on 16, declare 16.

### It is decided in the build

`db-version` is fixed when you compile. Changing it in an environment variable in production has no effect: Quarkus warns `Build time property cannot be changed at runtime`, and you need to compile again.

### Turning off the check

```properties
quarkus.hibernate-orm.database.version-check.enabled=false
```

With it off, the application with version 99 started. It is useful for databases that imitate PostgreSQL and answer with another version number. In the other cases, leave it on.

### A database that Quarkus does not know

```properties
quarkus.datasource.db-kind=other
quarkus.datasource.jdbc.driver=com.example.Driver
quarkus.hibernate-orm.dialect=com.example.MyDialect
```

For a dialect that comes with Hibernate, only the short name is enough, such as `Cockroach`. I did not test this configuration: look at the documentation of your database.

## Trade-offs

- **Declare the version**: it is one line, and it warns you when an environment is behind.
- **When updating the database, update the number later**: first all the environments, then `db-version`.
- **Do not write the dialect if you do not need it**: with `db-kind` it is already chosen, and an old line copied from the internet may choose the wrong one.

## Documentation Links

- [Hibernate ORM guide — Quarkus](https://quarkus.io/guides/hibernate-orm) — source guide covering dialect auto-detection, `db-version`, explicit `quarkus.hibernate-orm.dialect`, and `database.version-check.enabled`.
