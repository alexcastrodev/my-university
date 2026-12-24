---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

MongoDB has indexes that do more than accelerate: one deletes old documents by itself, another finds what is close on the map, another searches for words. Each one has an error that gives no warning. This lesson shows how to use them, and what happens when they go wrong.

## Use Cases

- Delete sessions and codes that have expired.
- Find the closest stores.
- Do a simple text search.

## Deep Dive

I ran everything with MongoDB 8.3.

### TTL: delete by itself

```javascript
db.sessions.createIndex({ createdAt: 1 }, { expireAfterSeconds: 3600 })
```

It deletes one hour after `createdAt`. Two cautions:

- **It is not immediate.** The cleaning passes from time to time (by default, every 60 seconds). In my test, a document with a deadline of 1 second lasted 14 seconds more. If the expired document cannot be used, verify the date when reading as well.
- **Only `Date` counts.** A document with the date in text, and another without the field, **were never deleted**, and there was no error.

To expire at a specific moment, save the final date in the field and use `expireAfterSeconds: 0`.

### Map

```javascript
db.stores.createIndex({ location: "2dsphere" })
db.stores.insertOne({ name: "Porto", location: { type: "Point", coordinates: [-8.61, 41.15] } })

db.stores.aggregate([
  { $geoNear: {
      near: { type: "Point", coordinates: [-8.42, 41.55] },
      distanceField: "meters",
      maxDistance: 50000
  } }
])
```

It brings from the closest to the farthest, with the distance in meters. From Braga to Porto it gave 47 km.

The order is **longitude, latitude**, the opposite of what the maps show. With them exchanged, my search answered an empty list, without an error. It only complains if the number is impossible, like a latitude of -120.

### Words

```javascript
db.articles.createIndex({ title: "text", body: "text" }, { default_language: "portuguese" })
db.articles.find({ $text: { $search: "corrida lisboa" } })
```

| Search | Result |
|---|---|
| `correram` | also finds "Corrida" and "corredores" |
| `lisboa banco` | documents with one **or** the other |
| `"rua em lisboa"`, in quotes | the exact phrase |
| `config` | **does not find** "Configuração": only entire words |
| `configuracao`, without accents | **did not find** "Configuração" |

Each collection can only have one text index, but it can cover several fields. For search while typing, typing errors and good ranking, use MongoDB Search, Elasticsearch or Meilisearch.

### A collection of fixed size

```javascript
db.createCollection("lastEvents", { capped: true, size: 1048576, max: 1000 })
```

When it fills up, the oldest leave: with `max: 3`, from five insertions the last three were left. In general, a TTL is more flexible.

### Files

GridFS divides a file greater than 16 MB into pieces of 255 KB. Today, for photos and videos, the most common is a file storage such as S3, with only the address in MongoDB: it is cheaper, and does not enlarge the backup.

## Trade-offs

- **A TTL can delete a lot at once.** When creating one in a large and old collection, the deletion competes with the application.
- **A search by words is not a search by meaning.** For this, see `mongodb-atlas-search-and-vector-search`.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil, and Kristina Chodorow, "MongoDB: The Definitive Guide", 3rd Edition (O'Reilly, 2020) — Chapter 6, "Special Index and Collection Types", p. 133-159](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/) — doc
- [MongoDB Documentation — Geospatial Indexes](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-geospatial/) — doc
- [MongoDB Documentation — Geospatial Queries](https://www.mongodb.com/docs/manual/geospatial-queries/) — doc
- [MongoDB Documentation — Text Indexes](https://www.mongodb.com/docs/manual/core/index-text/) — doc
- [MongoDB Documentation — TTL Indexes](https://www.mongodb.com/docs/manual/core/index-ttl/) — doc
- [MongoDB Documentation — Capped Collections](https://www.mongodb.com/docs/manual/core/capped-collections/) — doc
- [MongoDB Documentation — GridFS](https://www.mongodb.com/docs/manual/core/gridfs/) — doc
- [MongoDB Documentation — MongoDB Search Overview](https://www.mongodb.com/docs/search/) — doc
