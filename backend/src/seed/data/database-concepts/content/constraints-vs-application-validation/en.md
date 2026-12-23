---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Understand why "check in the code and then save" does not guarantee a rule when there are two requests at the same time, and which rules the database can guarantee by itself.

## Use Cases

- There are two accounts with the same e-mail, although the code checks before creating.
- The last seat was sold twice.
- Deciding whether a validation belongs in the application, in the database, or in both.

## Deep Dive

### The check that lets things through

```java
if (!users.existsByEmail(email)) {      // 1. asks
    users.save(new User(email));        // 2. writes
}
```

Between 1 and 2, another request does the same and also receives "does not exist". Sixteen connections, 16,000 attempts, over 2,000 possible e-mails, with 1 ms between the two steps:

| Isolation level | Rows | Duplicates |
|---|---|---|
| Read Committed (the default) | 2,025 | **25** |
| Repeatable Read | 2,034 | **35** |
| Serializable | 2,000 | 0, with 1,302 transactions repeated |

Putting it inside a transaction does not solve it. Repeatable Read does not either: each one sees a photo without the other's row, and there is no conflict, because they insert different rows. `@Transactional` is not a lock.

### The rule in the database

```sql
ALTER TABLE users ADD CONSTRAINT users_email_uq UNIQUE (email);
```

```sql
INSERT INTO users (email) VALUES ($1) ON CONFLICT (email) DO NOTHING;
```

The same test: **0 duplicates**. The second transaction waits for the first one on the index entry, and then finds out that it already exists. There is no interval to exploit.

In the application, handle the error instead of asking before:

```java
try {
    users.saveAndFlush(new User(email));
} catch (DataIntegrityViolationException e) {
    throw new EmailAlreadyUsed(email);
}
```

`saveAndFlush` matters: without it, Hibernate may send the `INSERT` only on the commit, outside your `try`. Check the **name** of the constraint, because the same exception appears for any violation.

### How common this is

Bailis and colleagues studied this in 2015 in open source applications written with Ruby on Rails. The validations written in the application were **37 times** more common than transactions. The authors called this mechanism **feral** concurrency control: it lives outside, without the database's protection.

The study does not say that everything is wrong: up to 86.9% of the uses are safe even with concurrency. The problem is in the rest.

### Which rules are safe in the application

The question is: **does the rule look only at this row, or at others?**

| Rule | Looks at | In the application |
|---|---|---|
| the e-mail has an `@` | the row itself | safe |
| the price is positive | the row itself | safe |
| the e-mail is unique | the other rows | **not safe** |
| the customer of the order exists | another table | **not safe**: it can be deleted in the middle |
| at most 5 items per cart | a count of rows | **not safe** |
| two bookings do not overlap | the other rows | **not safe** |

### The tool for each case

| Rule | In PostgreSQL |
|---|---|
| unique | `UNIQUE` |
| unique only among the active ones | `CREATE UNIQUE INDEX ... WHERE deleted_at IS NULL` |
| unique ignoring upper and lower case | `CREATE UNIQUE INDEX ... (lower(email))` |
| exists in another table | `FOREIGN KEY` |
| value within a limit | `CHECK (stock >= 0)` |
| periods that do not overlap | `EXCLUDE` or `WITHOUT OVERLAPS` |

For stock, `CHECK` together with a relative `UPDATE` solves it without a prior reading:

```sql
UPDATE products SET stock = stock - 1 WHERE id = $1;  -- fails if it would be negative
```

### When there is no constraint for it

"At most 5 items per cart" does not have one. The options, from the simplest:

1. **Lock the row of the owner**: `SELECT ... FROM carts WHERE id = $1 FOR UPDATE`, then count and insert. Everyone who changes this cart goes through the same place.
2. **Serializable**, with repetition of the transaction when it fails. It protects any rule, even the ones nobody thought about, and costs repetitions (8% in the test above).

### Do both

The validation in the application continues to be useful: it gives a clear message, all the errors at once, before touching the database. The constraint is the guarantee. If they disagree, the database is right.

## Trade-offs

- **Rules in the database are more difficult to change.** A new constraint in a large table needs care (see `postgresql-changing-large-tables-without-downtime`).
- **The error message arrives raw.** You need to translate the name of the constraint, and only the first violation is reported.
- **A foreign key costs one check per write**, and needs an index on the side of the child for deletions to be fast.
- **They do not cross databases.** Between two services there is no foreign key. There, the rule becomes a process with compensation (see `saga-pattern`).
- **The duplicates already there prevent the creation.** Find and resolve them first: `GROUP BY email HAVING count(*) > 1`.

## Documentation Links

- [PostgreSQL 18: Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html) - doc
- [PostgreSQL 18: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html) - doc
- [PostgreSQL 18: INSERT, ON CONFLICT](https://www.postgresql.org/docs/18/sql-insert.html) - doc
- [Bailis et al., "Feral Concurrency Control: An Empirical Investigation of Modern Application Integrity", SIGMOD 2015](https://doi.org/10.1145/2723372.2737784) - paper
