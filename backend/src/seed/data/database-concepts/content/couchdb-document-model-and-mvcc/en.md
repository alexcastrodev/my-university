---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

In CouchDB, every document has a version number, `_rev`, and you need to show the current one to change it. In my test, of six people that saved at the same time, one succeeded and five received an error 409. Nobody passed over anybody without knowing. This lesson shows how to work with this.

## Use Cases

- Save and update documents with common HTTP requests.
- Treat the error 409 correctly.
- Decide if CouchDB suits an application that works offline.

## Deep Dive

I ran everything with CouchDB 3.5.

### Everything is HTTP

There is no driver. Any language that makes an HTTP request can use it:

```bash
curl -u admin:secret -X PUT http://localhost:5984/shop
curl -u admin:secret -X PUT http://localhost:5984/shop/o1 \
  -H 'content-type: application/json' -d '{"customer":"ana","total":10}'
```

```text
{"ok":true,"id":"o1","rev":"1-d38a754bb64c2778204ed1affb4cc53c"}
```

### Update

| I did | Answer |
|---|---|
| `PUT` without `_rev` | `409 Document update conflict` |
| `PUT` with the current `_rev` | `201`, and a new `_rev`, `2-...` |
| `PUT` again with the old one | `409` |

There is a second care: the `PUT` **exchanges the entire document**. I sent only `total`, and the field `customer` disappeared. Read, change what you want, and send everything back.

### What to do with the 409

Read again and repeat the change:

```javascript
const db = 'http://localhost:5984/shop';
const headers = {
  authorization: 'Basic ' + Buffer.from('admin:secret').toString('base64'),
  'content-type': 'application/json',
};

async function change(id, edit) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const doc = await (await fetch(`${db}/${id}`, { headers })).json();
    const res = await fetch(`${db}/${id}`, {
      method: 'PUT', headers, body: JSON.stringify(edit(doc)),
    });
    if (res.status !== 409) return res.json();
  }
  throw new Error('too many conflicts');
}

await change('c', (doc) => ({ ...doc, n: doc.n + 1 }));
```

With 20 sums at the same time, the total was right: 20. But there were 160 conflicts in the way. For a counter that everyone changes, save one document per event, and add them up in a view.

### Several documents at once

`_bulk_docs` is fast, but is **not a transaction**. I sent two, one with a conflict:

```text
[{"id":"c","error":"conflict"}, {"ok":true,"id":"new","rev":"1-731b..."}]
```

The answer was `201`, and one of them failed. Always look at each item. What needs to change together stays in the same document.

### It is not a history

It is still possible to read an old version by its `_rev`, and this is tempting. But the cleaning (*compaction*), that runs by itself, deletes them. In my test, it reduced the file from 88 to 25 MB, and the old versions became `missing`. To keep a history, create documents.

### Who can enter

Since version 3, it does not start without an administrator. A common user received `403` until I put them in the `members` of the database (`_security`).

## Trade-offs

- **The error 409 is the good part:** in a database without this, one of the changes would be lost in silence.
- **Few new projects choose it.** Its strong point is synchronizing with devices without a network: see `couchdb-replication-and-changes-api`.

## Documentation Links

- [Luc Perkins, Eric Redmond, and Jim R. Wilson, "Seven Databases in Seven Weeks", 2nd Edition (Pragmatic Bookshelf, 2018) — Chapter 5, "CouchDB", Introduction and Day 1: "CRUD, Fauxton, and cURL Redux"](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) — doc
- [Apache CouchDB Documentation — Technical Overview](https://docs.couchdb.org/en/stable/intro/overview.html) — doc
- [Apache CouchDB Documentation — Replication and Conflict Model](https://docs.couchdb.org/en/stable/replication/conflicts.html) — doc
- [Apache CouchDB Documentation — HTTP Document API (revisions, `_rev`, conflict responses)](https://docs.couchdb.org/en/stable/api/document/common.html) — doc
- [Apache CouchDB Documentation — Release Notes (What's New in 3.5)](https://docs.couchdb.org/en/stable/whatsnew/3.5.html) — doc
- [PouchDB Documentation — Conflicts Guide](https://pouchdb.com/guides/conflicts.html) — doc
