---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Which type to use in the primary key? The discussion usually stays in taste: "UUID is more modern", "a number is faster". The choice is made on the first day, is copied by all the foreign keys, and is one of the most expensive to change afterwards.

PostgreSQL 18 changed the answer a little, by bringing `uuidv7()` built in. This concept measures the four common options with 5 million rows and shows where the difference comes from, and which one to choose.

## Use Cases

- **Creating a table** in a new system.
- **Understanding why writing got slow** in a table with random UUIDs.
- **Exposing identifiers** in URLs and APIs.
- **Creating ids outside the database**, in the application or on the mobile phone.

## Deep Dive

### The options

```sql
CREATE TABLE a (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);
CREATE TABLE b (id uuid DEFAULT uuidv7() PRIMARY KEY);
CREATE TABLE c (id uuid DEFAULT gen_random_uuid() PRIMARY KEY);   -- v4
```

- **`bigint`**: 1, 2, 3. 8 bytes.
- **UUID v4**: 122 random bits. 16 bytes.
- **UUID v7**: starts with the time, in milliseconds, and the rest is random. 16 bytes.

### Measuring

5 million rows, on PostgreSQL 18 with 256 MB of `shared_buffers`:

| Key | Insertion | Index size |
|---|---|---|
| `bigint` | 5.8 s | 107 MB |
| UUID v7 | 7.9 s | 150 MB |
| UUID v4 | **15.3 s** | 192 MB |
| UUID v4 saved as `text` | not measured | **365 MB** |

The v4 took almost twice as long as the v7, and both have the same 16 bytes. The difference is not the size. It is the **order**.

### Why random is expensive

An index is kept in order. Numbers that grow always go in at the end, on the same page, which is already in memory. A random value falls anywhere: each insertion touches a different page.

This has a second price. The first time a page changes after a checkpoint, PostgreSQL writes the **entire** page to the log (WAL). I inserted 200 thousand more rows, one at a time, right after a checkpoint:

| Key | Log written | Time |
|---|---|---|
| `bigint` | 27 MB | 0.9 s |
| UUID v7 | 30 MB | 1.0 s |
| UUID v4 | **170 MB** | 1.5 s |

Almost 6 times more log, which goes to the disk, to the replicas and to the backup. And here the index still fitted in memory. When it no longer fits, each insertion may become a read from disk, and this is when people notice.

The size also comes from there: when pages split in the middle, they stay partly empty.

### The v7 tells the time

```sql
SELECT uuid_extract_timestamp(id) FROM b LIMIT 1;   -- the time of creation
```

Anyone who sees the id knows when the row was created. For an order, it does not matter. For a user, or a medical record, it may be more than you want to show. The v4 reveals nothing.

And the `bigint` reveals another thing: `/orders/1042` today and `/orders/1100` tomorrow tell a competitor how many orders you have. It also invites trying 1041.

**No id is protection.** Checking whether the person may see that order is mandatory with any of them. See `object-level-authorization-and-idor`.

### Which one to choose

| Situation | Key |
|---|---|
| a single database, internal tables | `bigint` |
| the id is created outside the database, or several databases will be joined | UUID v7 |
| the id appears in a URL and the time must not leak | `bigint` inside, and a v4 to the outside |

The last one, in a table:

```sql
CREATE TABLE orders (
    id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    public_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE
);
```

The foreign keys use the small number, and the outside world sees only the `public_id`. It costs an extra index, with the price of the v4, but only in the tables that are exposed.

### Three mistakes

- **UUID in a text column.** The index was 365 MB, against 192 with the `uuid` type. The same value, and every foreign key repeats the waste.
- **`int` instead of `bigint`.** It ends at 2.1 billion, and the change happens in a hurry. See `postgresql-changing-large-tables-without-downtime`.
- **Ordering by the id thinking that it is the creation order.** With `bigint` and v7 it is almost that, and not exactly: transactions finish in a different order from the one in which they started, and clocks of different machines differ. If the order matters, have a column for it.

## Trade-offs

- **In a small table, it makes no difference.** With thousands of rows, choose for convenience.
- **Do not migrate because of this table.** Changing the key of a large system costs more than the gain, in most cases. New tables may start with v7: the type is the same, so v4 and v7 can live together in the same column.
- **Before version 18**, generate the v7 in the application. .NET 9 has a function for it. Java 25 does not (its `randomUUID` is v4), and needs a library.
- **A number is easier for people.** Saying "order 1042" on the phone is worth something. If the key is a UUID, consider a short code for display.
- **My numbers are from a computer with a fast disk.** The difference of the v4 grows with a slow disk and with an index larger than memory.

## Documentation Links

- [PostgreSQL 18: UUID Functions](https://www.postgresql.org/docs/18/functions-uuid.html) - doc
- [RFC 9562: Universally Unique IDentifiers (UUIDs)](https://www.rfc-editor.org/rfc/rfc9562.html) - doc
- [PostgreSQL 18: WAL Configuration](https://www.postgresql.org/docs/18/wal-configuration.html) - doc
