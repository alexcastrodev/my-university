---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Without an index, MongoDB reads the entire collection for each search. With the right one, in my test, it read 60 documents in place of 300,000. The order of the fields within the index changes the result a lot. This lesson shows how to choose it, and how to verify.

## Use Cases

- Discover why a search is slow.
- Create an index for a filter with sorting.
- Guarantee that an email does not repeat.

## Deep Dive

I ran everything with MongoDB 8.3 and 300,000 orders.

### Before and after

```javascript
db.orders.createIndex({ user: 1 })
db.orders.find({ user: 42 }).explain("executionStats").executionStats
```

| | Documents read | Time |
|---|---|---|
| Without an index (`COLLSCAN`) | 300,000 | 54 ms |
| With it (`IXSCAN`) | **60** | 1 ms |

In the plan, compare `totalDocsExamined` with `nReturned`: they should be close.

### How it is stored

The index is a tree with the values in order. Follow the insertion of `42, 17, 63, 8, 55, 91, 70`:

```viz
type: btree
node root keys=42 | insert(42): the index is empty, so 42 becomes the root -- one B-tree node, one WiredTiger page.
node root keys=17,42 | insert(17): 17 sorts before 42 and the root has room (2 of 3 keys), so it just slots in, in order.
node root keys=17,42,63 | insert(63): root = [17, 42, 63] -- now FULL at 2t-1 = 3 keys.
remove root | insert(8): the root is FULL, so split it BEFORE descending into it.
node root2 keys=42 | Median 42 is promoted into a brand-new root. This is the only way the index gets taller -- at the top, never at the leaves, which is why every leaf stays at the same depth.
node n17 keys=17 parent=root2 index=0 | The keys below the median become the left child.
node n63 keys=63 parent=root2 index=1 | The keys above the median become the right child.
node n17 keys=8,17 parent=root2 index=0 | Now finish insert(8): 8 is less than 42, so descend left into [17], which has room -> insert 8.
node n63 keys=55,63 parent=root2 index=1 | insert(55): 55 is greater than 42, so descend right into [63], which has room -> insert 55.
node n63 keys=55,63,91 parent=root2 index=1 | insert(91): descend right into [55, 63] -> insert 91. That leaf is now FULL.
remove n63 | insert(70): 70 would descend right, but [55, 63, 91] is FULL. Split it first.
node root2 keys=42,63 | Median 63 promotes into the root, which held only 1 key and so has room -- the split stops here instead of propagating further up.
node n55 keys=55 parent=root2 index=1 | [55] stays as the middle child, covering keys strictly between 42 and 63.
node n91 keys=91 parent=root2 index=2 | [91] becomes the new rightmost child, covering keys above 63.
node n91 keys=70,91 parent=root2 index=2 | Now finish insert(70): 70 is greater than 63, so descend into the rightmost child -> insert 70.
```

As it is in order, it serves for equality, for ranges and for sorting.

### The order of the fields: equality, sort, range

```javascript
db.orders.createIndex({ status: 1, at: -1, total: 1 })

db.orders.find({ status: "paid", total: { $gt: 900 } }).sort({ at: -1 }).limit(20)
```

| Index | Entries read |
|---|---|
| None | 300,000 documents |
| `status, total, at` | 9,900, and it still sorts in memory |
| `status, at, total` | **206**, and it stops upon completing 20 |

First the fields compared with equality, then that of the `sort`, and finally that of the range (`$gt`, `$lt`). With both created, MongoDB chose the best by itself.

An index `{ a, b, c }` also serves for `a` and for `a, b`. It did not serve for a search only by `at`, the second field: it read everything.

### When the index does not help

| Search | Entries read |
|---|---|
| `/^Nome29999/` | 12 |
| `/29999$/` | **300,000** |
| `/^nome29999/i` | **300,000** |
| `{ user: { $ne: 42 } }` | 299,941 |

### Unique

With `unique: true`, two users **without** an email already conflict: the missing field counts as `null`. The solution is a partial index:

```javascript
db.users.createIndex(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $exists: true } } }
)
```

A partial index is also small: use it for "only the open orders". The search needs to repeat the condition of the filter, or the index is ignored.

### How much it costs

Inserting 20,000 documents took 101 to 104 ms without indexes, and 145 to 224 ms with five. See which ones nobody uses:

```javascript
db.orders.aggregate([{ $indexStats: {} }])
```

Before deleting, hide it (`db.orders.hideIndex("user_1")`) for a few days: returning is immediate.

## Trade-offs

- **The active indexes should fit in memory.** If not, each search goes to the disk.
- **A small collection does not need one.** With a few hundred documents, reading everything is fast.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 5, "Indexes", p. 96-153](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Indexes](https://www.mongodb.com/docs/manual/indexes/) — doc
- [MongoDB Documentation — Compound Indexes](https://www.mongodb.com/docs/manual/core/index-compound/) — doc
- [MongoDB Documentation — The ESR (Equality, Sort, Range) Rule](https://www.mongodb.com/docs/manual/tutorial/equality-sort-range-guideline/) — doc
- [MongoDB Documentation — Analyze Query Performance and explain Results](https://www.mongodb.com/docs/manual/reference/explain-results/) — doc
- [MongoDB Documentation — Partial Indexes](https://www.mongodb.com/docs/manual/core/index-partial/) — doc
- [MongoDB Documentation — WiredTiger Storage Engine](https://www.mongodb.com/docs/manual/core/wiredtiger/) — doc
