---
version: 1.3
updatedAt: 2026-12-24
---
## Objective

I created an index on `customer` and `total` in CouchDB, searched only by `customer`, and it read the **50,000 documents**. The index was there, and was not used. This lesson shows the two ways of searching, views and Mango, and how to verify if the search uses the index.

## Use Cases

- Add up sales by country and by day.
- Search by a field that is not the `_id`.
- Discover why a search is slow.

## Deep Dive

I ran everything with CouchDB 3.5 and 50,000 orders.

### Mango: search by fields

```json
{
  "selector": { "customer": "c42" },
  "limit": 200,
  "execution_stats": true
}
```

Send it with `POST` to `/shop/_find`. Without an index, it works, reads everything and warns: `No matching index found`. Create one with `POST` in `/shop/_index`:

```json
{ "index": { "fields": ["customer"] }, "name": "by-customer" }
```

| Search | Index | Documents read |
|---|---|---|
| `customer` | none | 50,000 |
| `customer` | `[customer, total]` | **50,000** |
| `customer`, and `total` ≥ 0 | `[customer, total]` | 100 |
| `customer` | `[customer]` | 100 |
| `customer` with `$in` of two values | `[customer]` | **50,000** |
| `customer` with `$or` | `[customer]` | **50,000** |

Two rules, different from other databases:

- The index is only used if the search mentions **all** of its fields. A document without `total` is not in the index, and CouchDB does not want to hide it from you.
- `$in` and `$or` do not use it. Do one search per value.

Look at `total_docs_examined` in the answer, and use `/_explain` before production. And one more: without `limit`, only 25 come.

### Views: to add up

A view is a function in JavaScript that is saved in the database:

```javascript
// _design/orders, view "by_day"
function (doc) {
  if (doc.type === 'order') emit([doc.country, doc.day], doc.total);
}
// reduce: "_sum"
```

| Request | Returns |
|---|---|
| `?group_level=1` | the total of each country |
| `?group_level=2` | the total of each country and day |
| `?reduce=false&startkey=["PT","2026-12-20"]&endkey=["PT","2026-12-24"]` | the orders in the range |

The keys are ordered, and therefore the most general part comes first. Use the ready functions `_sum`, `_count` and `_stats`: they are much faster than one in JavaScript.

### The first search is the slow one

| Search | Time |
|---|---|
| First, creates the index | 2,354 ms |
| Second | 4 ms |
| After one new document | 7 ms |
| After **changing** the function | 2,267 ms |

The index is updated when someone reads, and only with what changed. But changing the function redoes everything, and whoever searches waits. In a large database this can take hours.

The way out: save the new view in another design document, do one search for it to be created, and only then point the application to it.

### Errors in silence

A function that fails in a document only skips it. My view with an error returned zero rows, without any warning: the message was in the log. Test `if (doc.address)` before using `doc.address.city`.

## Trade-offs

- **There is no `JOIN`,** nor a search not foreseen that is fast. If you need reports, copy the data to PostgreSQL.
- **Each view occupies disk,** and slows the update. Delete those that nobody uses.

## Documentation Links

- [Luc Perkins, Eric Redmond, Jim R. Wilson, "Seven Databases in Seven Weeks", 2nd Edition (Pragmatic Bookshelf, 2018) — Chapter 5, "CouchDB", Day 2: "Creating and Querying Views", p. 145-158](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) — doc
- [Apache CouchDB Documentation — Views Introduction (map/reduce, emit, B-tree indexing)](https://docs.couchdb.org/en/stable/ddocs/views/intro.html) — doc
- [Apache CouchDB Documentation — View Functions Reference (built-in reducers: _sum, _count, _stats)](https://docs.couchdb.org/en/stable/ddocs/ddocs.html#view-functions) — doc
- [Apache CouchDB Documentation — /{db}/_find (Mango queries)](https://docs.couchdb.org/en/stable/api/database/find.html) — doc
- [CouchDB Blog — "Feature: Mango Query" (August 2016, CouchDB 2.0)](https://blog.couchdb.org/2016/08/03/feature-mango-query/) — doc
