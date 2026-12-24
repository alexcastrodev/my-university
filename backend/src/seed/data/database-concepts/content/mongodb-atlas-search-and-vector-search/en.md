---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

MongoDB can search for words with typing errors, and also by meaning, using vectors. Both have a behavior that confuses: if the index does not exist, or has the wrong name, the answer is an **empty list, without an error**. This lesson shows the two searches, with measured results.

## Use Cases

- Do a good search in a site.
- Find similar texts, even with other words.
- Give the right documents to an AI model (RAG).

## Deep Dive

I ran everything with the local image of Atlas (`mongodb/mongodb-atlas-local`), with MongoDB 8.3.

### A separate process

The search does not run in the database itself, but in another process, `mongot`, which copies the data. It exists in Atlas, and can also be installed on your own servers. Two consequences:

- A new document takes a while to appear. In mine, it was 0.9 seconds. Do not use this search for "I just saved, show it to me".
- It is one more thing using memory and disk.

### Search for words

```javascript
db.articles.createSearchIndex({
  name: "default",
  definition: { mappings: { dynamic: true }, analyzer: "lucene.portuguese" }
})

db.articles.aggregate([
  { $search: { text: { query: "configuracao", path: "title", fuzzy: { maxEdits: 1 } } } },
  { $limit: 10 },
  { $project: { title: 1, score: { $meta: "searchScore" } } }
])
```

| Search | Common text index, in Portuguese | `$search` |
|---|---|---|
| `configuracao`, without accents | does not find | **finds** "Configuração" |
| `lisbos`, with an error | does not find | finds "Lisboa", with `fuzzy` |

### Search by meaning

An AI model transforms each text into a list of numbers, the *embedding*. Similar texts have close lists. You save this list in the document, and create the index:

```javascript
db.articles.createSearchIndex("byMeaning", "vectorSearch", {
  fields: [
    { type: "vector", path: "embedding", numDimensions: 1024, similarity: "cosine" },
    { type: "filter", path: "language" }
  ]
})
```

```javascript
db.articles.aggregate([
  { $vectorSearch: {
      index: "byMeaning",
      path: "embedding",
      queryVector: vector,
      numCandidates: 200,
      limit: 10,
      filter: { language: "pt" }
  } }
])
```

The vector of the question needs to come from the **same model** as those of the documents. If you exchange the model, recalculate all of them.

### `numCandidates`: speed or certainty

Comparing with all would be slow, so the search looks at only a few candidates. With 20,000 vectors, I asked for 10 and compared with the correct answer:

| `numCandidates` | Correct ones |
|---|---|
| 10 | **66%** |
| 50 | 96% |
| 200 | 100% |

Start with 20 times the `limit`. For few documents (up to some thousands), use `exact: true`, which looks at all of them.

### Filter inside, and not afterwards

I asked for 10 results of a category that has 1% of the documents:

| | Results |
|---|---|
| `filter` within `$vectorSearch` | 10 |
| `$match` afterwards | **0** |

Afterwards, only the 10 already chosen are filtered. The field of the filter needs to be in the index. It is also like this that you guarantee that a user only sees **their own** documents.

### Errors without warning

- An index with the wrong name: 0 results, without an error.
- A document saved with a vector of another size: accepted, and never found.

After creating the index, wait for `queryable` to be true in `$listSearchIndexes`.

### The two together

Codes and names go better with words; questions go better with meaning. `$rankFusion` joins the two lists in one.

## Trade-offs

- **The vectors need to fit in memory.** 1 million of 1,024 numbers are about 4 GB. *Quantization* reduces it, with a small loss.
- **Already using PostgreSQL?** The `pgvector` extension does the same.
- **The nearest is not always good.** There are always 10 results, even if none has to do with it: use a minimum score.

## Documentation Links

- [MongoDB Documentation — MongoDB Search (formerly Atlas Search) Overview](https://www.mongodb.com/docs/search/) — doc
- [MongoDB Documentation — MongoDB Vector Search Overview](https://www.mongodb.com/docs/vector-search/) — doc
- [MongoDB Documentation — $vectorSearch Aggregation Stage](https://www.mongodb.com/docs/vector-search/query/aggregation-stages/vector-search-stage/) — doc
- [MongoDB Documentation — $search Aggregation Stage](https://www.mongodb.com/docs/search/query/aggregation-stages/search/) — doc
- [MongoDB Documentation — How to Index Fields for Vector Search](https://www.mongodb.com/docs/vector-search/index/vector-search-type/) — doc
- [MongoDB Documentation — Retrieval-Augmented Generation (RAG) with MongoDB](https://www.mongodb.com/docs/vector-search/tutorials/rag/) — doc
- [MongoDB Documentation — How to Perform Hybrid Search](https://www.mongodb.com/docs/vector-search/hybrid-search/hybrid-search-overview/) — doc
- [MongoDB Documentation — Review Deployment Options for Vector Search](https://www.mongodb.com/docs/vector-search/deployment/deployment-options/) — doc
- [MongoDB Documentation — MongoDB Search and Vector Search on Self-Managed Deployments](https://www.mongodb.com/docs/search/self-managed/current/) — doc
- [MongoDB Documentation — Known Limitations for Self-Managed mongot](https://www.mongodb.com/docs/search/self-managed/current/limitations/) — doc
- [MongoDB Documentation — Compatibility and Requirements for mongot](https://www.mongodb.com/docs/search/self-managed/current/deployment/compatibility-requirements/) — doc
- [MongoDB Documentation — Vector Quantization](https://www.mongodb.com/docs/vector-search/about/vector-quantization/) — doc
