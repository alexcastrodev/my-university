---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Build a good text search with what PostgreSQL already has: words in any form, order by relevance, tolerance to typing errors and accents. For many systems, this is enough, without another server to operate.

## Use Cases

- Searching articles, products or messages by words.
- Replacing `ILIKE '%term%'`, which became slow.
- Suggesting "did you mean ...?" for a name with a typo.

## Deep Dive

### Why ILIKE does not scale

In 300,000 articles, looking for a word that exists in only one of them:

| Query | Time |
|---|---|
| `body ILIKE '%museum%'` | 283 ms, reads the whole table |
| `search @@ websearch_to_tsquery('english', 'museum')` with a GIN index | **0.04 ms** |

Besides, `ILIKE '%running%'` does not find "runs", `ILIKE '%run%'` finds "brunch", and neither knows which result is the best.

### Words become lexemes

```sql
SELECT to_tsvector('english', 'Databases were running queries');
-- 'databas':1 'queri':4 'run':3
```

The text is divided into words, those without meaning (`were`) leave, and the rest is reduced to the stem. The search goes through the same process, so "run" finds "running". Irregular forms stay out: "ran" does not become "run". The number is the position, used for searching phrases.

**The language matters.** With `'portuguese'`, "As consultas rodavam nos bancos" becomes `'banc' 'consult' 'rod'`. With `'simple'`, nothing is reduced: good for codes and names.

### A complete setup

```sql
ALTER TABLE article ADD COLUMN search tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english', title), 'A') ||
    setweight(to_tsvector('english', body),  'B')) STORED;

CREATE INDEX article_search ON article USING gin (search);
```

The generated column is always up to date, without a trigger. The weights say that the title is worth more than the body.

```sql
SELECT id, title, ts_rank(search, q) AS rank
FROM article, websearch_to_tsquery('english', 'garden network') q
WHERE search @@ q
ORDER BY rank DESC
LIMIT 20;
```

### Use websearch_to_tsquery for what the user types

It understands what people already know from search sites and never gives a syntax error:

```sql
SELECT websearch_to_tsquery('english', '"garden network" -coffee or run');
-- 'garden' <-> 'network' & !'coffe' | 'run'
```

`to_tsquery` requires operators, and the text of a user breaks it.

To show the excerpt with the word highlighted, use `ts_headline`, only on the 20 rows of the page. It reads the original text and is slow. It also does **not** make the HTML of the text safe: escape it before showing.

### Accents

In Portuguese, whoever types "coracao" expects to find "coração":

| Word typed without an accent | `'portuguese'` | with `unaccent` |
|---|---|---|
| cafe | finds | finds |
| pao, acao, coracao, indice | **does not find** | finds |

Create a configuration of your own:

```sql
CREATE EXTENSION unaccent;
CREATE TEXT SEARCH CONFIGURATION pt (COPY = portuguese);
ALTER TEXT SEARCH CONFIGURATION pt
  ALTER MAPPING FOR hword, hword_part, word WITH unaccent, portuguese_stem;
```

Then use `to_tsvector('pt', ...)` in the column and in the search. Calling `unaccent(title)` directly in the generated column fails with `generation expression is not immutable`.

### Typos: trigrams

Full-text search only finds whole words: looking for "musem" returned zero. The `pg_trgm` extension compares pieces of three letters:

```sql
CREATE EXTENSION pg_trgm;
CREATE INDEX article_title_trgm ON article USING gin (title gin_trgm_ops);

SELECT title, similarity(title, 'marathn') FROM article
WHERE title % 'marathn' ORDER BY 2 DESC LIMIT 3;
-- Marathon | 0.545
```

The same index also speeds up `ILIKE '%arath%'`, which went to 0.01 ms. Use it for short fields: names, titles, codes. A common design: full-text search first and, if nothing comes, trigrams as a suggestion.

### Where it becomes slow

The word "garden" exists in 221,000 of the 300,000 articles. Ordering by relevance took **93 ms**, and the index did not help: `ts_rank` needs to calculate the grade of each row found. GIN knows **which** rows have the word, not which ones are the best.

Ways out: filter before (category, date), order by date instead of relevance, or limit the candidates in a subquery.

### The size

| | Size |
|---|---|
| Table, with the `search` column | 359 MB |
| GIN index of the search | 226 MB |
| Trigram index of the title | 8 MB |

Creating the column rewrote the table in 7 seconds with it locked. In a big table in production, follow the steps of `postgresql-changing-large-tables-without-downtime`.

## Trade-offs

- **When to go to Elasticsearch or OpenSearch**: counting by facets over millions of results, relevance adjusted by a team, many languages in the same field. Before that, a second system brings the work of keeping both in sync.
- **`ts_rank` does not take into account how rare the word is in the collection.** Engines with BM25 do, and usually order better.
- **Writing gets more expensive.** Each change in the text recalculates the column and updates the GIN index.
- **It does not understand meaning.** "Car" does not find "automobile". For that there are synonyms, or vector search (see `postgresql-vector-search-with-pgvector`). The two together tend to be better than each one alone.

## Documentation Links

- [PostgreSQL Documentation: Full Text Search](https://www.postgresql.org/docs/18/textsearch.html) - doc
- [PostgreSQL Documentation: Controlling Text Search](https://www.postgresql.org/docs/18/textsearch-controls.html) - doc
- [PostgreSQL Documentation: pg_trgm](https://www.postgresql.org/docs/18/pgtrgm.html) - doc
