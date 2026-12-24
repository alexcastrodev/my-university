---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Two CouchDBs can receive writes separately, without a network between them, and synchronize later. When both change the same document, CouchDB chooses one, keeps the other and **gives no error**. If you do not look for it, someone's change disappears from the screen. This lesson shows how to find and resolve it.

## Use Cases

- Keep a mobile application working without a network.
- Synchronize stores or branches.
- React to each change of a database.

## Deep Dive

I ran everything with two instances of CouchDB 3.5.

### Replicate

A replication goes in **one direction**. For both sides, create two:

```json
{
  "_id": "lisbon-to-porto",
  "source": "http://user:password@lisbon:5984/shop",
  "target": "http://user:password@porto:5984/shop",
  "continuous": true
}
```

Save this document in the database `_replicator`. It survives a restart, and tries again by itself after a failure. A change arrived on the other side in 134 ms. If you repeat a replication, it only sends what is missing.

### The conflict

```mermaid
sequenceDiagram
    participant L as Lisbon
    participant P as Porto
    Note over L,P: both have the price 10
    L->>L: price 20
    P->>P: price 30
    L->>P: replicates
    P->>L: replicates
    Note over L,P: both show 20, and keep 30 as a conflict
```

I read on both sides, and the answer was the same: `price: 20`. It was not chance: both apply the same rule, without talking:

1. The version with **more edits** wins. I tested it: three old edits beat a more recent one.
2. In a tie, the largest text of the `_rev`.

Therefore the winner is **not** the most recent, nor the most correct. It is only the same for everyone. (Two identical edits are not a conflict: they generate the same `_rev`.)

### Find

The common reading does not warn. You need to ask:

```bash
curl -u admin:secret 'http://localhost:5984/shop/p1?conflicts=true'
```

```text
{"_id":"p1","_rev":"2-d331...","price":20,"_conflicts":["2-79cc..."]}
```

To list all of them, create a view with `if (doc._conflicts) emit(doc._id, doc._conflicts)`, and look at it periodically.

### Resolve

Read the two versions, decide, save the correct one and **delete the loser**:

```json
{ "docs": [
  { "_id": "p1", "_rev": "2-d331137e38c7da9c95857333d99fe3dd", "price": 25 },
  { "_id": "p1", "_rev": "2-79cc759a33e23ec2c86b419e31978264", "_deleted": true }
] }
```

Send it to `_bulk_docs`. After the next replication, the other side was also without a conflict.

It is better to avoid them: save **facts** in new documents ("sold 2 units"), instead of changing a total.

### Follow the changes

```bash
curl -u admin:secret \
  'http://localhost:5984/shop/_changes?feed=continuous&since=now&include_docs=true'
```

Good for updating a search engine or a cache. Two cautions: it shows only the **last** state of each document (I made five edits, and one line appeared), so it is not an audit; and the same change can arrive twice.

You can filter by a field, both here and in the replication: `"selector": {"country": "PT"}`.

### In the browser

PouchDB is a database in JavaScript that keeps the data in the browser, and speaks this same protocol. It is the most common reason to choose CouchDB.

## Trade-offs

- **The one that decides the conflict is you.** CouchDB does not lose the data, but nor does it know which one is right.
- **A filter is not security:** whoever can read the database can read everything. Separate one database per user.

## Documentation Links

- Luc Perkins, Eric Redmond, and Jim R. Wilson, "Seven Databases in Seven Weeks," 2nd Edition (Pragmatic Bookshelf, 2018) — Chapter 5, "CouchDB," Day 3
- [Apache CouchDB Documentation — Introduction to Replication](https://docs.couchdb.org/en/stable/replication/intro.html) — doc
- [Apache CouchDB Documentation — Replication Protocol](https://docs.couchdb.org/en/stable/replication/protocol.html) — doc
- [Apache CouchDB Documentation — Replicator Database](https://docs.couchdb.org/en/stable/replication/replicator.html) — doc
- [Apache CouchDB Documentation — Changes Feed (`_changes`)](https://docs.couchdb.org/en/stable/api/database/changes.html) — doc
- [Apache PouchDB — the JavaScript Database that Syncs](https://pouchdb.apache.org/) — doc
