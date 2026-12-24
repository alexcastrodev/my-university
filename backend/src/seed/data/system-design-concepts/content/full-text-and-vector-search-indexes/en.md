---
version: 1.1
updatedAt: 2026-12-24
title: "Full-Text Search and Vector Embedding Indexes"
description: "A vector search with a filter by shop asked for 490 results and returned 7, without an error. Word index, trigrams and vectors in PostgreSQL, what each one finds, and why the filter needs care."
difficulty: Intermediate
readingTime: 6
tags:
  - Search
  - Vector Databases
  - Data Storage
  - AI Infrastructure
prerequisites:
  - "OLTP Storage Engines: B-Trees vs. LSM-Trees"
related:
  - label: "OLTP Storage Engines: B-Trees vs. LSM-Trees"
    slug: oltp-storage-btrees-vs-lsm-trees
  - label: "Designing a Search Autocomplete System"
    slug: search-autocomplete-system
---

## Overview

I made 49 searches by similarity, each asking for the 10 closest products of **one shop**. The shop had 1,005 products. The expected was 490 results. **7** came, and no error.

A common index finds exact values and ranges. To search for words, for typing errors and for meaning, there are other indexes. This lesson shows three, what each one finds, and the trap of the filter.

I ran the tests with PostgreSQL 18 and pgvector.

## Searching for Words

In 1 million texts, I searched for `waterproof`:

| Method | Time |
|---|---|
| `ILIKE '%waterproof%'`, without an index | 517 ms |
| Word index (`tsvector` with GIN) | **0.1 ms** |
| Trigram index (`pg_trgm`), with the same `ILIKE` | 0.9 ms |

The word index is **inverted**: for each word, it keeps the list of the texts where it appears. As at the end of a book.

```mermaid
flowchart LR
    B["boot"] --> D1["texts 5, 10, 15"]
    W["waterproof"] --> D2["texts 5, 10, 90"]
    D1 --> R["both: 5, 10"]
    D2 --> R
```

```sql
ALTER TABLE doc ADD ts tsvector
  GENERATED ALWAYS AS (to_tsvector('english', body)) STORED;
CREATE INDEX ON doc USING gin (ts);

SELECT id FROM doc
WHERE ts @@ websearch_to_tsquery('english', 'waterproof boot');
```

It knows the language: `boot` finds `boots`. Use the configuration of your language, such as `'portuguese'`.

## Pieces of Words and Typing Errors

The word index does not find a piece from the middle of a word. The **trigram** divides the text into groups of 3 letters. It makes `ILIKE '%proof%'` fast, and measures similarity: `watrproof` and `waterproof` have 0.62, from 0 to 1.

The indexes are large. For a table of 196 MB, 174 MB for words and 144 MB for trigrams.

## Searching by Meaning

"Shoes for rain" does not have the word `waterproof`. An **embedding** model transforms the text into a list of numbers, and texts with a similar meaning have close numbers.

Comparing with all of them gives the exact answer: 17.7 ms for 200 thousand items. The **HNSW** index is faster and **approximate**: it goes through a graph of neighbors and may not find all.

| `hnsw.ef_search` | Right ones, of 490 | Time |
|---|---|---|
| 10 | 329 | 0.25 ms |
| 40 (the default) | 400 | 0.34 ms |
| 200 | **490** | 0.62 ms |

The default left 18% out. My vectors are artificial, so measure with yours: compare with the exact search, without the index.

## The Trap of the Filter

```sql
SELECT id FROM item WHERE shop = 7
ORDER BY emb <-> $1 LIMIT 10;
```

The index first finds the 40 closest of **all the shops**, and only then applies the filter. Almost none is from shop 7.

| With the filter by shop | Returned, of 490 | Right ones |
|---|---|---|
| Default | **7** | 7 |
| `SET hnsw.iterative_scan = strict_order` | 490 | 234 |
| Common index on `shop`, without HNSW | 490 | **490**, in 0.3 ms |

If the filter leaves few rows, a common index on the filter and the exact calculation are better: faster and without errors. If it leaves many, use `iterative_scan` and increase `ef_search`.

## Which One to Use

| The user types | Use |
|---|---|
| Words that are in the text | word index |
| A code, a piece of a name, with errors | trigrams |
| A question, with other words | vectors |
| Any of them | words and vectors, and join the two lists |

Vectors are bad at exact codes, such as `SKU-4471`. That is why the last line is the most common in good searches.

Start in PostgreSQL. Go to Elasticsearch or OpenSearch when you need refined relevance, counts by category in large volumes or many languages.

## Trade-offs

- **More types of search** mean more indexes, and slower writes.
- **An approximate index** exchanges right answers for speed. Decide how many you accept losing.
- **When changing the embedding model**, all the vectors need to be recalculated.

## Interview Questions

- What is an inverted index?
- Why can a vector search with a filter return fewer results than requested?
- How do you discover how many right answers the HNSW index is losing?
- When are vectors worse than a word search?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 4, "Storage and Retrieval", section "Multidimensional and Full-Text Indexes"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Elastic Docs — How full-text search works (inverted index, analysis, BM25 relevance scoring)](https://www.elastic.co/docs/solutions/search/full-text/how-full-text-works)
- [Yu. A. Malkov, D. A. Yashunin — "Efficient and robust approximate nearest neighbor search using Hierarchical Navigable Small World graphs" (arXiv:1603.09320)](https://arxiv.org/abs/1603.09320)
- [pgvector — PostgreSQL extension documentation (HNSW and IVFFlat index types)](https://github.com/pgvector/pgvector)
