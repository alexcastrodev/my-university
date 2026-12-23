---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

"Do not delete, just mark it as deleted." It takes one column, `deleted_at`, and it seems to solve everything: it is possible to undo, and nothing is lost.

Then a customer who deleted the account tries to register again, and the e-mail "already exists". A report counts people who left. And the table, in which 95% of the rows are dead, gets slower every month.

This concept shows what breaks with **soft delete** in PostgreSQL, how a partial index fixes the two worst parts, and when to move the row somewhere else instead of marking it.

## Use Cases

- **Undo**: the recycle bin, for 30 days.
- **Records that others reference**: a product that is no longer sold, but appears in old orders.
- **Investigation**: knowing what was deleted, and when.

## Deep Dive

### What breaks 1: the unique value

`ana@x.com` was marked as deleted, and registers again. With an ordinary `UNIQUE`:

```text
ERROR: duplicate key value violates unique constraint "customer_email_key"
```

For the database, the old row is still there. The rule that you want is "unique **among the living**", and this is a partial index:

```sql
CREATE UNIQUE INDEX customer_email_live ON customer (email) WHERE deleted_at IS NULL;
```

The new registration went in, and a second live one with the same e-mail was refused. Two consequences that I tested:

- **Undoing may fail.** Restoring the old Ana, with the new one already registered, violates the index. The restore button needs a message for this.
- **`ON CONFLICT (email)` stops working**, with "there is no unique or exclusion constraint matching". Repeat the condition:

```sql
INSERT INTO customer VALUES (4, 'ana@x.com', NULL)
ON CONFLICT (email) WHERE deleted_at IS NULL DO NOTHING;
```

### What breaks 2: speed

2 million documents, 95% marked as deleted. One owner has 400, of which 20 are alive. With an ordinary index on `owner`, PostgreSQL finds the 400, opens each one, and throws away 380:

| Index | Size | Table blocks read | Discarded rows |
|---|---|---|---|
| on `owner` | 13 MB | 400 | 380 |
| on `owner`, only the living | **0.8 MB** | **20** | 0 |

```sql
CREATE INDEX doc_live ON doc (owner) WHERE deleted_at IS NULL;
```

Smaller, and it does not even look at the dead. The query needs to have `deleted_at IS NULL` for the index to be used.

The table, however, is still there: 488 MB, when the living would occupy 24 MB. Backup, `VACUUM` and any complete read pay for this.

### What breaks 3: whoever forgets the filter

Every query has to remember the `WHERE deleted_at IS NULL`. One of them will forget. Put it in a single place:

```sql
CREATE VIEW live_customer WITH (security_invoker = true) AS
SELECT * FROM customer WHERE deleted_at IS NULL;
```

And let the application read from the view. `security_invoker` makes the permissions be those of whoever queries, and not those of whoever created the view. In Hibernate, `@SoftDelete` does the same. In Entity Framework, a global filter.

### What breaks 4: the foreign key

I created an order for a customer marked as deleted, and the database accepted it: the row exists. `ON DELETE CASCADE` does not fire either, because there was no `DELETE`. Everything that the foreign key did for you becomes code.

### The alternative: move it

If nobody needs to read the deleted ones every day, take them out of the table:

```sql
WITH gone AS (
    DELETE FROM doc WHERE id = 42 RETURNING *
)
INSERT INTO doc_archive SELECT *, now() FROM gone;
```

It is a single command, so it either does both things or none. The main table goes back to having only the living, the ordinary `UNIQUE` works, and no query needs a filter. To undo, do the opposite path. The cost: a second table to keep up to date with each migration, and the foreign keys that point to the row need to be handled first.

### Which one to choose

| Situation | Form |
|---|---|
| few deletions, undo is common | `deleted_at` + partial indexes |
| most of the rows end up deleted | move to an archive |
| "no longer sold", "account closed" | it is not deletion: it is a **state**, with a name |
| wanting to know who changed what | history table |
| the person asked to erase their data | **really delete** |

The third line is the most forgotten. A discontinued product was not deleted. `status = 'DISCONTINUED'` says more, and raises the right questions.

## Trade-offs

- **Personal data.** Marking is not erasing. If the law or the customer asks for removal, the data has to go away, or be anonymized, and the archive counts too.
- **Set a deadline.** A recycle bin without cleaning only grows. A job that really deletes after 30 days solves it.
- **Do not put it in all the tables.** A shopping cart item can simply be deleted. Decide case by case.
- **Backup is not undo.** Restoring an entire database because of one row takes hours. If undoing is a feature, it needs to be planned.
- **`deleted_at` is better than `is_deleted`.** It takes the same place in the query, and also says when.

## Documentation Links

- [PostgreSQL 18: Partial Indexes](https://www.postgresql.org/docs/18/indexes-partial.html) - doc
- [PostgreSQL 18: CREATE VIEW, security_invoker](https://www.postgresql.org/docs/18/sql-createview.html) - doc
