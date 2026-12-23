---
version: 1.1
updatedAt: 2026-12-23
---
## Objective

Understand that in PostgreSQL an `UPDATE` does not change a row: it writes a new version. From this come three things that every developer meets: tables that grow without new data, `VACUUM`, and transactions that read an old value and write a wrong one.

## Use Cases

- A table with 100,000 rows takes 46 MB, when it should take 4 MB.
- Two requests at the same time discount from the same balance, and one of the discounts disappears.
- `VACUUM` runs and does not free anything, because of a transaction someone forgot open.

## Deep Dive

Measured in PostgreSQL 18.

### An UPDATE writes another row

```sql
SELECT ctid, xmin, bal FROM acc;    -- (0,1)  907  100
UPDATE acc SET bal = 90;
SELECT ctid, xmin, bal FROM acc;    -- (0,2)  908   90
```

`ctid` is the physical position, and it changed. The old version is still in position `(0,1)`, marked as ended by transaction 908. Whoever started before continues to see it. This is **MVCC**: readers do not block writers, and writers do not block readers.

### The old versions take up space

| Moment (table of 100,000 rows) | Size |
|---|---|
| start | 4.3 MB |
| after 10 updates of all the rows | 46 MB |
| after `VACUUM` | 46 MB |
| 5 more updates | 46 MB |
| after `VACUUM FULL` | 4.3 MB |

`VACUUM` does not shrink the file: it marks the space as **reusable**. That is why 5 more updates did not make the table grow. Only `VACUUM FULL` gives the space back, and it locks the table against everything, reads included, while it works. Autovacuum does the common `VACUUM` for you. Do not turn it off.

### The forgotten transaction

`VACUUM` can only remove versions that nobody can still see. With another session with a transaction open, even over a different table:

```
tuples: 0 removed, 200000 remain, 100000 are dead but not yet removable
```

After that transaction ended:

```
tuples: 100000 removed, 100000 remain, 0 are dead but not yet removable
```

A connection "idle in transaction" for hours makes the whole database swell. Set a limit: `idle_in_transaction_session_timeout = '1min'`. And do not call an external API in the middle of a transaction.

### Updating a column without an index is cheaper

If no indexed column changes and there is free space in the same page, PostgreSQL does a **HOT** update, which does not touch the indexes. In the test, 5,000 of 5,000 updates of a column without an index were HOT, and none of the 5,000 on an indexed column. In tables with many updates, leave room with `fillfactor = 70` or similar, and think twice before indexing a column that changes all the time.

### The lost update

Two sessions read the balance 100 and each one discounts 10:

```sql
SELECT bal FROM acc WHERE id = 1;            -- both read 100
UPDATE acc SET bal = 90 WHERE id = 1;        -- value calculated in the application
```

In `READ COMMITTED`, the default, the final balance was **90**, not 80. No error appeared. Three ways to fix it:

| Fix | Result |
|---|---|
| `UPDATE acc SET bal = bal - 10` | 80 |
| `SELECT ... FOR UPDATE` before calculating | 80 |
| `REPEATABLE READ` | the second one receives `could not serialize access due to concurrent update` and must repeat |

Prefer the first one whenever the calculation fits in SQL.

### Write skew: the rule that spans two rows

The rule: at least one doctor on call. Ana and Bia, at the same time, see 2 on call, and each one takes **herself** off:

| Level | On call at the end |
|---|---|
| `REPEATABLE READ` | **0** |
| `SERIALIZABLE` | 1, and one session receives an error |

Each one changed a different row, so there is no conflict to detect in `REPEATABLE READ`. Berenson et al. described this anomaly in 1995, when defining snapshot isolation. `SERIALIZABLE` detects it:

```
ERROR:  could not serialize access due to read/write dependencies among transactions
HINT:  The transaction might succeed if retried.
```

Ports and Grittner describe how this level was implemented in PostgreSQL. It does not lock the reads, and in their tests the performance was "only slightly below that of snapshot isolation".

### Whoever uses these levels must repeat

`REPEATABLE READ` and `SERIALIZABLE` refuse transactions as part of normal operation. The error has the code `40001`. The application must repeat **the whole transaction**, reads included, with a limit of attempts and a small random wait.

### What SERIALIZABLE costs

16 connections, each transaction reading two rows and changing one, in a table with 10,000:

| Level | Transactions per second | Repeated |
|---|---|---|
| `READ COMMITTED` | 39,036 | 0% |
| `REPEATABLE READ` | 39,020 | 0.1% |
| `SERIALIZABLE` | 36,744 | 0.1% |
| `SERIALIZABLE`, table **without an index** | **692** | **72%** |

The cost was 6%, as long as there is an index. Without it, each read goes through the whole table, PostgreSQL records that the transaction read **everything**, and any write becomes a conflict. If the repetitions go up, look first for a sequential scan.

## Trade-offs

- **`SERIALIZABLE` only protects if everyone uses it.** A transaction in `READ COMMITTED` that touches the same data stays outside the check.
- **An explicit lock is simpler when the conflict is known.** `SELECT ... FOR UPDATE` on a "parent" row solves many rules without repetition, in exchange for a queue.
- **A constraint is better than a level.** `UNIQUE`, `CHECK` and `EXCLUDE` hold at any level, and nobody forgets to use them.
- **Snapshots are not free.** The longer the transaction, the more old versions the whole database must keep. For a long report, use a replica.

## Documentation Links

- [PostgreSQL Documentation: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html) - doc
- [PostgreSQL Documentation: Routine Vacuuming](https://www.postgresql.org/docs/18/routine-vacuuming.html) - doc
- [PostgreSQL Documentation: Heap-Only Tuples (HOT)](https://www.postgresql.org/docs/18/storage-hot.html) - doc
- [Ports and Grittner, "Serializable Snapshot Isolation in PostgreSQL", VLDB 2012](https://arxiv.org/abs/1208.4179) - paper
- [Berenson et al., "A Critique of ANSI SQL Isolation Levels", SIGMOD 1995](https://doi.org/10.1145/223784.223785) - paper
