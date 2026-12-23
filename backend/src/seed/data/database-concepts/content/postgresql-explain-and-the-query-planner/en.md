---
version: 1.1
updatedAt: 2026-12-23
---
## Objective

Read the output of `EXPLAIN` and find out why a query is slow. PostgreSQL chooses a plan by estimating how many rows each step returns. When the estimate is wrong, the plan is usually wrong too, and the fix is rarely "add an index".

## Use Cases

- A query was fast yesterday and takes 25 seconds today, with the same data model.
- You created an index and PostgreSQL ignores it.
- You need to show, with numbers, that a change made a query better.

## Deep Dive

The numbers below come from PostgreSQL 18, with a table `orders` of 2 million rows (240 MB).

### Read the plan from the inside out

```sql
EXPLAIN (ANALYZE) SELECT * FROM orders WHERE customer_id = 4242;
```

```
Gather  (cost=1000.00..42187.76 rows=11 width=91) (actual time=7.909..38.411 rows=14.00 loops=1)
  Buffers: shared hit=27528 read=3242
  ->  Parallel Seq Scan on orders  (cost=0.00..41186.66 rows=5 ...) (actual ... rows=4.67 loops=3)
        Filter: (customer_id = 4242)
        Rows Removed by Filter: 666662
Execution Time: 38.477 ms
```

- The most indented line runs first and feeds the line above it.
- `cost` is the estimate, in a unit that only serves to compare plans. `actual time` is in milliseconds.
- `rows` appears twice: the estimate (11) and what really came (14). **Compare these two first.**
- `actual` values are the average per loop. With `loops=3`, multiply by 3.
- `Buffers` counts pages of 8 kB. Here it read 30,770 pages to return 14 rows.

After `CREATE INDEX ON orders (customer_id)`, the same query reads 17 pages and takes 0.145 ms. Since PostgreSQL 18, `ANALYZE` shows `Buffers` without asking. In earlier versions, write `EXPLAIN (ANALYZE, BUFFERS)`.

`EXPLAIN ANALYZE` **executes** the query. For an `UPDATE` or a `DELETE`, put it inside `BEGIN` and `ROLLBACK`.

### An ignored index is often the right decision

There is an index on `status`. In the table, 97% of the orders are `done`:

| Query | Plan | Time |
|---|---|---|
| `status = 'done'` (1.94 million rows) | Seq Scan | 133 ms |
| `status = 'pending'` (18 thousand rows) | Index Scan | 14 ms |

To fetch almost the whole table, going through the index first is more work. The planner knows the frequency of each value because `ANALYZE` keeps statistics of each column.

### A function on the column hides the index

```sql
-- 49 ms: reads the 2 million rows
WHERE date(created_at AT TIME ZONE 'UTC') = '2025-06-01'

-- 0.7 ms: uses the index on created_at
WHERE created_at >= '2025-06-01 00:00Z' AND created_at < '2025-06-02 00:00Z'
```

The index stores `created_at`, not the result of `date(...)`. Leave the column alone on one side of the comparison. The estimate also improves: 5,750 rows for 5,760 real ones.

### The wrong estimate that costs 25 seconds

The table `ev` received 300,000 new rows and `ANALYZE` had not run yet. For the planner, the value `'b'` practically did not exist:

```
Nested Loop  (rows=1) (actual rows=5999.00 loops=1)
  Rows Removed by Join Filter: 899994001
  ->  Seq Scan on ev  (rows=1) (actual rows=300000.00 loops=1)
  ->  Seq Scan on nt  (rows=3000) (actual rows=3000.00 loops=300000)
Execution Time: 24756.002 ms
```

Expecting 1 row, it chose to read `nt` once for each row of `ev`. There were 300,000, so it compared 900 million pairs. After `ANALYZE ev`:

```
Hash Join  (rows=5030) (actual rows=5999.00 loops=1)
Execution Time: 16.109 ms
```

Same query, same indexes, 1,500 times faster. Leis et al. measured several systems and concluded that all the estimators "routinely produce large errors", and that errors in the row estimate weigh much more on performance than errors in the cost model.

Autovacuum runs `ANALYZE` by itself, but only some time after the change. **After a big load, run `ANALYZE` yourself**, before the first query.

### Columns that depend on each other

The planner multiplies the probabilities, as if the columns were independent. But every customer of New York is in the US:

```sql
SELECT * FROM customers WHERE country = 'US' AND city = 'New York';
-- estimated: 1,929    real: 20,000

CREATE STATISTICS customers_geo (dependencies, mcv) ON country, city FROM customers;
ANALYZE customers;
-- estimated: 20,027   real: 20,000
```

There is a trap in the default. `CREATE STATISTICS` without a list of types creates all of them, and the list of the most common pairs (`mcv`) keeps only 100. If your pair is not in it, the dependency is not consulted either. With 1,000 cities of the same size, looking for a city together with its state (500 real rows):

| Statistics | Estimate |
|---|---|
| none | 10 |
| default, all types | **10** |
| only `dependencies` | 499 |
| default, with `ALTER STATISTICS ... SET STATISTICS 1000` | 503 |

After creating the statistics, run `EXPLAIN` again and check that the estimate really changed.

### A script for a slow query

1. Run `EXPLAIN (ANALYZE, BUFFERS)` with the real values of the slow case.
2. Look for the innermost line where the estimated and the real `rows` differ by 10 times or more.
3. If there is one: `ANALYZE`, extended statistics, or rewrite the condition.
4. If there is none, look for the line with the most `Buffers` and a high `Rows Removed by Filter`. There an index helps.
5. Measure again and keep both plans.

## Trade-offs

- **`EXPLAIN ANALYZE` has its own cost.** It measures each line of the plan, and this can slow down queries with many short loops. `EXPLAIN (ANALYZE, TIMING OFF)` keeps the row counts and reduces the cost.
- **A small database lies.** With 100 rows in the development machine, a sequential scan always wins. Test with a volume and a distribution close to production.
- **Do not force the plan.** `SET enable_seqscan = off` is useful to compare, in a session. In production it hides the wrong estimate and creates another problem in a different query.
- **The plan can change by itself.** The data grows and the planner changes its choice at some point. Follow the queries with `pg_stat_statements` instead of trusting a plan you saw once.

## Documentation Links

- [PostgreSQL Documentation: Using EXPLAIN](https://www.postgresql.org/docs/18/using-explain.html) - doc
- [PostgreSQL Documentation: Statistics Used by the Planner](https://www.postgresql.org/docs/18/planner-stats.html) - doc
- [PostgreSQL 18 Release Notes](https://www.postgresql.org/docs/18/release-18.html) - doc
- [Leis et al., "How Good Are Query Optimizers, Really?", VLDB 2015](https://www.vldb.org/pvldb/vol9/p204-leis.pdf) - paper
