---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Hibernate knows how to create the tables from your classes. In development this is great. In production it is dangerous. This configuration separates the two:

```properties
%dev.quarkus.hibernate-orm.schema-management.strategy=drop-and-create
%prod.quarkus.hibernate-orm.schema-management.strategy=validate
```

This lesson shows what each option does, with the result of each one.

## Use Cases

- Starting a project without writing `CREATE TABLE`.
- Discovering, when starting, that the database does not match the code.
- Not deleting the production database.

## Deep Dive

I ran everything with Quarkus 4.0 and PostgreSQL 18.

### The options

| Option | What it does | Use in |
|---|---|---|
| `none` | Nothing | Production |
| `validate` | Compares, and does not start if something is missing | **Production** |
| `update` | Adds what is missing | Almost never |
| `drop-and-create` | **Deletes everything** and creates again | Development and tests |

If you say nothing in production, it is `none`. My application started without any warning, and only gave an error in the first query: `relation "product" does not exist`.

### `validate`: finds out early

With a column missing, the application did not even start:

```text
Schema validation: missing column [name] in table [Product]
```

That is why I prefer `validate` to `none` in production: the error appears in the deploy, and not in the hands of the customer.

### Why not `update`

It seems perfect: it adds the columns that are missing. I had a table with the column `title`, and in the class the field was called `name`:

```text
before:  id, title
after:   id, title, name
```

It does not know that you **renamed** it. It created another one, empty, and the data stayed in the old one. It also never deletes a column.

### Test data: `import.sql`

Put a file called `import.sql` in `src/main/resources`, and Quarkus runs it after creating the tables:

```sql
insert into Product(id, name) values (1, 'pen');
```

In the test, the product was there. In production, the file was **not** run, even with the tables being created: outside development and tests, it is off by default.

### And how do the tables get to production?

With a migration tool. See [Flyway in Quarkus](flyway-integration-with-hibernate-orm).

## Trade-offs

- **Always write the `%dev.` or `%prod.`**: `drop-and-create` without a prefix is valid in production too, and deletes everything at each start.
- **`drop-and-create` loses what you typed**: in development, put what you always need in `import.sql`.
- **`validate` checks tables and columns, not everything**: a missing index, for example, does not appear.
- **The user of the database in production**: if possible, it should not have permission to delete tables. Then, not even a mistake deletes them.

## Documentation Links

- [Hibernate ORM guide — Quarkus](https://quarkus.io/guides/hibernate-orm) — source guide covering `schema-management.strategy` values, `sql-load-script`/`import.sql`, and `%dev`/`%prod` profile recommendations.
