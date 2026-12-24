---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

A search in MongoDB is an object, and this creates its own surprises: a filter on a list can match with two different items, `null` finds whoever does not have the field, and a login can be fooled with `{ "$ne": null }`. This lesson shows them with real answers.

## Use Cases

- Write filters with lists and fields inside fields.
- Paginate without getting slow.
- Protect a login or a search against injection.

## Deep Dive

I ran everything with MongoDB 8.3.

### The basics

```javascript
db.orders.find(
  { status: "paid", total: { $gte: 100 } },   // filter
  { _id: 0, status: 1, total: 1 }             // only these fields
).sort({ total: -1 }).limit(20)
```

Several fields are joined with "and". For "or" in the same field, use `$in: ["paid", "sent"]`; for different fields, `$or`.

### Fields within fields

The document has `addr: { city: "P", zip: 1 }`:

| Filter | Finds? |
|---|---|
| `{ "addr.city": "P" }` | yes |
| `{ addr: { city: "P", zip: 1 } }` | yes |
| `{ addr: { zip: 1, city: "P" } }` | **no: the order counts** |

Always use the dot.

### Lists: the most common trap

I look for someone with a score above 8 in subject `x`:

```javascript
{ grades: [ { subject: "x", score: 5 }, { subject: "y", score: 9 } ] }
```

| Filter | Finds this document? |
|---|---|
| `{ "grades.score": { $gt: 8 }, "grades.subject": "x" }` | **yes, wrongly** |
| `{ grades: { $elemMatch: { score: { $gt: 8 }, subject: "x" } } }` | no |

In the first, each condition can be satisfied by a different item. `$elemMatch` requires the same one. It also happens with numbers: `[5, 25]` matches `{ $gt: 10, $lt: 20 }`.

### `null` finds whoever does not have it

`{ phone: null }` brings the documents with `null` **and** those without the field. For only the first ones, `{ phone: { $type: "null" } }`; to know if the field exists, `$exists`.

### Injection

There is no SQL, but there is injection. If the login passes the body of the request directly:

```javascript
db.users.findOne({ user: body.user, pass: body.pass })
// the attacker sends { "user": "admin", "pass": { "$ne": null } }
```

In my test the filter found the administrator **without the password**. Verify that each value is text before using it (`typeof body.pass === "string"`), and keep passwords with a hash, compared in the application. Do not use `$where`, which executes JavaScript.

### Pagination

In 300,000 documents, page 12,501:

| | Entries read in the index |
|---|---|
| `.skip(250000).limit(20)` | 250,020 (62 ms) |
| `.find({ _id: { $gt: last } }).limit(20)` | **20** (less than 1 ms) |

Always with a `sort`: without it, the order is not guaranteed.

### Upper and lower case

`{ email: "ana@x" }` does not find `Ana@x`. Save already in lower case, or use a collation, which also solves the order of names: without it, the result was `Bia, Zé, ana, Árvore`.

```javascript
db.people.find().sort({ name: 1 }).collation({ locale: "en" })
```

## Trade-offs

- **The answer comes in batches.** `find` returns a cursor, and `toArray()` brings everything to memory: put a `limit`.
- **A regular expression only uses the index well if it begins with `^`,** and without the `i` option.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 4, "Querying", p. 74-93](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Query Documents](https://www.mongodb.com/docs/manual/tutorial/query-documents/) — doc
- [MongoDB Documentation — Query and Projection Operators](https://www.mongodb.com/docs/manual/reference/operator/query/) — doc
- [MongoDB Documentation — Iterate a Cursor](https://www.mongodb.com/docs/manual/tutorial/iterate-a-cursor/) — doc
- [MongoDB Documentation — BSON Comparison Order](https://www.mongodb.com/docs/manual/reference/bson-type-comparison-order/) — doc
- [MongoDB Documentation — $where](https://www.mongodb.com/docs/manual/reference/operator/query/where/) — doc
