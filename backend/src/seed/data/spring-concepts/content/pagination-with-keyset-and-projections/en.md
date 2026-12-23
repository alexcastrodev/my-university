---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Paginate large tables without the last pages becoming slow, and bring from the database only the columns that the screen shows. And see why the keyset pagination ready in Spring Data may **not** be faster on PostgreSQL.

## Use Cases

- A list with infinite scroll.
- An API that others go through from beginning to end.
- A list screen that loads entities with large texts without using them.

## Deep Dive

The table of the measurements has 1 million articles, with an index on `(created_at DESC, id DESC)`.

### Page, Slice and what each one costs

```java
Page<Article> findAllBy(Pageable pageable);     // also counts the total
Slice<Row>    findSliceBy(Pageable pageable);   // only knows if there is a next one
```

| | First page | Page 40,000 |
|---|---|---|
| `Page` | **3,500 ms**, 2 queries | 678 ms |
| `Slice` | 3 ms, 1 query | **412 ms** |

`Page` runs a `count(*)` on the whole table every time (the first was slower because the data was still not in memory). Ask yourself whether anyone needs "page 1 of 50,000".

`Slice` solves the count, but not the depth. `OFFSET 800000` makes the database read and discard 800 thousand rows.

### Keyset: continue from where it stopped

Instead of "skip 800 thousand", say "after this one":

```java
Window<Row> findFirst20By(ScrollPosition position, Sort sort);

var sort = Sort.by("createdAt").descending().and(Sort.by("id").descending());
var first = repository.findFirst20By(ScrollPosition.keyset(), sort);
var next  = repository.findFirst20By(first.positionAt(first.size() - 1), sort);
```

The `id` at the end is mandatory: without a tiebreaker, rows with the same date repeat or disappear between pages.

### The surprise

| At depth 800,000 | Time |
|---|---|
| `Slice` with `OFFSET` | 412 ms |
| `Window` with keyset from Spring Data | **491 ms** |
| the same keyset, written by hand | **2 ms** |

The keyset was as slow as the offset. `EXPLAIN` shows why. Spring Data generates this:

```sql
WHERE created_at < ? OR (created_at = ? AND id < ?)
-- Index Scan ... Filter: (...)   Rows Removed by Filter: 799996
```

With `OR`, PostgreSQL uses the index only for the order, and discards row by row from the beginning. Comparing the two columns **together**, it jumps straight to the place:

```sql
WHERE (created_at, id) < (?, ?)
-- Index Scan ... Index Cond: (ROW(created_at, id) < ROW(...))
```

HQL accepts this syntax:

```java
@Query("""
    select new app.Row(a.id, a.title, a.createdAt) from Article a
    where (a.createdAt, a.id) < (:createdAt, :id)
    order by a.createdAt desc, a.id desc limit 20""")
List<Row> after(Instant createdAt, Long id);
```

It works when all the columns go in the same direction. With a **single** column that is unique, the `Window` of Spring Data was also fast: ordering only by `id`, 1.5 ms. If the identifier grows with time (a sequence, UUIDv7), that is the simplest solution.

Always confirm with `EXPLAIN`, on a deep page and with a real volume. With a thousand rows, everything looks good.

### The cursor for the client

Do not expose the columns. Join them, encode, and send as an opaque text:

```json
{ "items": [...], "next": "MjAyNi0wMS0wMVQwNTozMzoyMFp8MjAwMDA1" }
```

The client only returns it. When you receive it, validate it as any other input. If it brings a permission or a filter, sign it.

### Projections: fewer columns

```java
record Row(Long id, String title, Instant createdAt) { }

List<Row> findTop1000ByOrderByIdAsc();
```

Spring Data recognizes the `record` and selects only its columns. Reading 1,000 rows of a table with a text of 2 kB:

| | Time |
|---|---|
| entities | 8.0 ms |
| records | **2.6 ms** |

The entity also stays in the persistence context, with a copy to detect changes. For screens and APIs that only read, prefer a projection.

## Trade-offs

- **Keyset does not jump to page 37.** Only next and previous. For a table with numbers, use `OFFSET` and limit how far one can go.
- **The order needs an index.** Each new combination of order and filter asks for an index of its own.
- **Null values complicate the comparison.** Sort by `NOT NULL` columns.
- **With `OFFSET`, new rows move the pages**, and the user sees repeated items. Keyset does not have this problem.
- **For the total, an estimate may be enough.** "More than 1,000 results" is cheap: count with a limit.

## Documentation Links

- [Spring Data: Scrolling](https://docs.spring.io/spring-data/commons/reference/repositories/scrolling.html) - doc
- [Spring Data JPA: Projections](https://docs.spring.io/spring-data/jpa/reference/repositories/projections.html) - doc
- [Markus Winand: No Offset](https://use-the-index-luke.com/no-offset) - doc
