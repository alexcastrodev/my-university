---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Answer two different questions about the past: "what was the salary in February?" and "what did the system **say** in March that the salary in February was?". The first asks for the time of the fact. The second also asks for the time of the record. Keeping both is called **bitemporal** data.

## Use Cases

- A price that changes on a future date, or was corrected with a retroactive date.
- Reissuing a payslip or an invoice exactly as it was issued.
- An audit asks what was known on the day of the decision.

## Deep Dive

### Two times

| Time | Answers | Who defines it |
|---|---|---|
| **valid** time | since when is this true in the real world? | the business |
| **record** time (or transaction time) | since when does the system know it? | the clock of the database |

Most systems keep neither of the two: an `UPDATE` erases the past. Many keep the first. Few need both, and those that do usually discover it in an audit.

### Valid time, with the database guaranteeing it

PostgreSQL 18 accepts periods in the primary key:

```sql
CREATE EXTENSION btree_gist;

CREATE TABLE price (
    product int,
    amount  numeric NOT NULL,
    valid   daterange,
    PRIMARY KEY (product, valid WITHOUT OVERLAPS)
);

INSERT INTO price VALUES
    (1, 10, '[2026-01-01, 2026-07-01)'),
    (1, 12, '[2026-07-01,)');
```

`[` includes the date and `)` excludes it. With this convention, one period ends exactly where the next one begins, without a gap and without the famous "23:59:59". A period without an end is "until further notice".

A price that overlaps another is refused:

```
INSERT INTO price VALUES (1, 11, '[2026-06-01, 2026-08-01)');
ERROR:  conflicting key value violates exclusion constraint "price_pkey"
```

Doing this in the application has the same problem as the unique e-mail: two simultaneous requests pass (see `constraints-vs-application-validation`).

### Foreign key with a period

```sql
CREATE TABLE item (
    id int, product int, during daterange,
    FOREIGN KEY (product, PERIOD during) REFERENCES price (product, PERIOD valid)
);
```

The product must have a price during the **whole** period of the item. The database adds up the periods: an item from June 15 to July 15 is accepted, covered by the two prices. One that begins in December 2025, before the first price, is refused.

### The query

```sql
SELECT amount FROM price WHERE product = 1 AND valid @> DATE '2026-03-10';
```

`@>` means "contains". The index of the primary key serves this search.

### Bitemporal: correcting without erasing

On January 5, the system records that employee 7 earns 3,000. On March 10, HR informs that there was a raise to 3,500 **since February 1**.

```sql
CREATE TABLE salary (
    emp    int,
    amount int,
    valid  daterange,
    known  tstzrange DEFAULT tstzrange(now(), NULL),
    EXCLUDE USING gist (emp WITH =, valid WITH &&, known WITH &&)
);
```

The correction closes what was known and records the new knowledge, in a single transaction:

```sql
BEGIN;
UPDATE salary SET known = tstzrange(lower(known), now())
WHERE emp = 7 AND upper_inf(known);

INSERT INTO salary (emp, amount, valid) VALUES
    (7, 3000, '[2026-01-01, 2026-02-01)'),
    (7, 3500, '[2026-02-01,)');
COMMIT;
```

Nothing was erased. Now the same question has two answers, and both are correct:

| Question about February | Answer |
|---|---|
| as it was known on March 1 | 3,000 |
| as it is known today | 3,500 |

```sql
SELECT amount FROM salary
WHERE emp = 7
  AND valid @> DATE '2026-02-15'
  AND known @> TIMESTAMPTZ '2026-03-01';
```

The first answer explains why the February payslip had 3,000. The difference between the two is the amount to be paid.

### Do you need this?

1. Only the present matters: common table.
2. "What was the value on day X?": valid time. It solves prices, contracts, addresses, exchange rates.
3. "Who changed it and when?": an audit table, written by a trigger, is usually enough.
4. "What did we know on day X about day Y?": bitemporal. Payroll, insurance, accounting, medical records.

### Event sourcing is not the same

There the facts are kept in the order in which they arrived, and the state is calculated. This gives the record time for free. The valid time still needs to be a field of the event, and the question "how was February?" requires reprocessing (see `event-sourcing-and-cqrs`).

## Trade-offs

- **All queries need the period.** Forgetting `known @> now()` brings old versions, and the error is silent. A view with only the current data protects most of the code.
- **More rows and larger indexes.** GiST is heavier than a B-tree for writing.
- **ORMs do not help much.** The update becomes "close and insert", which does not match the model of an entity that changes.
- **The real deletion remains necessary.** Data protection laws may require erasing the history as well.
- **SQL Server and MariaDB have native record time** (temporal tables with system versioning). PostgreSQL does not: it is the pattern above, or an extension.

## Documentation Links

- [PostgreSQL 18: CREATE TABLE, WITHOUT OVERLAPS and PERIOD](https://www.postgresql.org/docs/18/sql-createtable.html) - doc
- [PostgreSQL 18: Range Types](https://www.postgresql.org/docs/18/rangetypes.html) - doc
- [Martin Fowler, "Bitemporal History"](https://martinfowler.com/articles/bitemporal-history.html) - doc
- [Richard Snodgrass, "Developing Time-Oriented Database Applications in SQL" (book, free PDF by the author)](https://www2.cs.arizona.edu/~rts/tdbbook.pdf) - doc
