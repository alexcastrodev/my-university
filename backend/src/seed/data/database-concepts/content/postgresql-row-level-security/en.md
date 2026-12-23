---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Make the database itself filter the rows each customer can see. With row-level security (RLS), a query that forgot the `WHERE tenant_id = ...` returns nothing from other customers. It is a second barrier, and it has gaps that need to be closed: the owner of the table, views and the connection pool.

## Use Cases

- A system with several customers in the same tables, where one forgotten filter becomes a data leak.
- A database accessed by more than one application, or by an analysis tool.
- Reviewing a system that already uses RLS, to check whether it protects for real.

## Deep Dive

Measured in PostgreSQL 18: a table `invoices` with 500,000 rows and 1,000 customers.

### The policy

```sql
CREATE ROLE app LOGIN;
GRANT SELECT, INSERT, UPDATE, DELETE ON invoices TO app;

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;

CREATE POLICY by_tenant ON invoices
    USING (tenant_id = nullif(current_setting('app.tenant', true), '')::int);
```

In each request, the application says who the customer is, inside the transaction:

```sql
BEGIN;
SELECT set_config('app.tenant', '7', true);   -- true: valid only in this transaction
SELECT count(*) FROM invoices;                -- 500, without any WHERE
COMMIT;
```

`set_config` accepts a parameter, and `SET LOCAL` does not. Do not build the command by joining text.

Writing is also protected. An `INSERT` for customer 8 fails:

```
ERROR:  new row violates row-level security policy for table "invoices"
```

### What happens when nobody says the customer

With the policy above, without `app.tenant` the query returns **0 rows**. This is the desired failure: closed.

The `nullif(..., '')` is there for a reason. After a transaction with `SET LOCAL` ends, the value goes back to an empty text, not to `NULL`. Without `nullif`, the next query fails with `invalid input syntax for type integer: ""`.

### Gap 1: who created the table is not filtered

| Who queries | Rows it sees |
|---|---|
| owner of the table | 500,000 |
| owner, with `FORCE ROW LEVEL SECURITY` | 500 |
| role `app` | 500 |
| superuser, or a role with `BYPASSRLS` | all, always |

If the application connects with the same user that runs the migrations, the policy **does nothing**, and no message warns about it. Use two users: one for the migrations and another, without special powers, for the application.

### Gap 2: a common view goes around the policy

```sql
CREATE VIEW v_invoices AS SELECT * FROM invoices;
```

The role `app`, as customer 7, queried the view and saw **500,000 rows**. By default a view runs with the permissions of its owner, who in this test was a superuser. The fix has existed since PostgreSQL 15:

```sql
CREATE VIEW v_invoices WITH (security_invoker = true) AS SELECT * FROM invoices;   -- 500 rows
```

`SECURITY DEFINER` functions have the same effect. Materialized views do not accept policies: do not give the application access to them.

### Gap 3: the connection pool

`SET app.tenant = '7'`, without `LOCAL`, stays in the connection. With a pool, the next request can receive that connection and see the data of customer 7. Always use the transaction form, `set_config(..., true)` or `SET LOCAL`. After `COMMIT`, the test returned 0 rows.

### Performance

```
Bitmap Heap Scan on invoices (actual rows=500)
  ->  Bitmap Index Scan on invoices_tenant
Execution Time: 0.193 ms
```

The policy becomes a condition of the query, and uses the index on `tenant_id`. **Create this index**, and start the other indexes with this column. A policy with a subquery in another table costs more: measure it with `EXPLAIN`, connected as the application role.

### Test the policy like code

In the automated tests, connect **as the application role** and check three things: customer A does not see B, writing for B fails, and without a customer nothing comes back. A test that connects as a superuser always passes and proves nothing.

## Trade-offs

- **It is a second barrier, not the only one.** Keep the filter in the application. Whoever can execute any SQL as `app` can also choose the `app.tenant`.
- **The rule moves away from the code.** Someone will spend an afternoon looking for why a query returns nothing. Document it, and version the policies in the migrations.
- **Rizvi et al.** listed in 2004 the drawbacks of leaving this control only in the application code, and proposed moving it to the database. The cost is that every administrative task needs a role of its own.
- **For a few large customers, separate databases or schemas isolate more.** RLS is good for many small customers in the same tables.

## Documentation Links

- [PostgreSQL Documentation: Row Security Policies](https://www.postgresql.org/docs/18/ddl-rowsecurity.html) - doc
- [PostgreSQL Documentation: CREATE POLICY](https://www.postgresql.org/docs/18/sql-createpolicy.html) - doc
- [PostgreSQL Documentation: CREATE VIEW (security_invoker)](https://www.postgresql.org/docs/18/sql-createview.html) - doc
- [Rizvi et al., "Extending Query Rewriting Techniques for Fine-Grained Access Control", SIGMOD 2004](https://doi.org/10.1145/1007568.1007631) - paper
