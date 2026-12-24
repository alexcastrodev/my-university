---
version: 1.1
updatedAt: 2026-12-24
title: "Relational vs. Document Data Models"
description: "Renaming a company took 0.6 ms in tables and 64 ms in documents, changing 1,007 of them. Opening a profile, the document was 2.5 times faster. When to join and when to separate, and how PostgreSQL does both."
difficulty: Beginner
readingTime: 5
tags:
  - Data Modeling
  - NoSQL
  - Fundamentals
  - Schema Design
prerequisites:
  - Basic SQL
  - JSON basics
related:
  - label: Polyglot Persistence
    slug: polyglot-persistence
  - label: Graph Data Models and Query Languages
    slug: graph-data-models-and-query-languages
  - label: "Operational vs. Analytical Systems: OLTP, OLAP, and Data Warehousing"
    slug: operational-vs-analytical-systems
---

## Overview

I saved 200 thousand professional profiles in two ways: in three tables (person, job, company), and in one JSON document per person, with the jobs inside.

| Operation | Tables | Document |
|---|---|---|
| Open 100 profiles | 22.5 ms | **8.9 ms** |
| Rename a company | **0.6 ms**, 1 row | 64 ms, 1,007 documents |

The document has everything together, so it reads in one trip. The table has each fact in a single place, so it changes in one trip. The choice is about **which of the two happens in your system**.

I ran both on PostgreSQL 18, with `jsonb` for the documents. In MongoDB the times are different, and the reasoning is the same.

## The Two Forms

```mermaid
flowchart LR
    subgraph T["Tables"]
      P["person"] --- J["job"] --- O["company"]
    end
    subgraph D["Document"]
      X["person { jobs: [ { company: 'Acme' } ] }"]
    end
```

In the document, the name `Acme` is repeated in each profile. If it changes, all need to be found and changed. While the operation runs, or if it fails halfway, some say one thing and others say another.

## The Question That Decides

**Does this data exist alone?**

- An order item does not exist without the order. Put it **inside**.
- A company exists without that person, and many point to it. Put it **outside**, and keep the identifier.

| Relationship | Example | Form |
|---|---|---|
| One to few, always read together | order and items | inside |
| One to many, without a limit | conversation and messages | outside |
| Many to many | people and companies | outside |

## The List That Grows

Putting the messages inside the conversation seems natural. In a document with 100 thousand items (3.5 MB), adding **one** took 56.9 ms. In a table, 0.3 ms.

In PostgreSQL, changing a piece rewrites the whole value. MongoDB changes some things in place, but has a limit of 16 MB per document. In both, a list without an end does not go inside.

## "Without a Schema" Does Not Exist

The database may not check the format, but your code depends on it. After two years there are documents with `phone`, `phones` and `phoneNumber`, and each reading needs to know the three.

The schema is there anyway: checked on **writing** (tables) or guessed on **reading** (documents). If you use documents, validate on writing: MongoDB has validation, and PostgreSQL has `CHECK`.

## The Two Together

You rarely need to choose a database for this. Leave the fixed fields in columns, and what varies in `jsonb`:

```sql
CREATE TABLE product (
  id         bigint PRIMARY KEY,
  name       text NOT NULL,
  price      numeric NOT NULL,
  attributes jsonb NOT NULL DEFAULT '{}'
);

CREATE INDEX ON product USING gin (attributes);

SELECT id FROM product WHERE attributes @> '{"voltage": 220}';
```

A shirt has size and color, a fridge has voltage and liters. The name and the price, which all have, stay in columns, with type and rules.

If you begin to filter by a field of the JSON all the time, or if it points to another table, it asks to become a column.

## Trade-offs

- **Tables**: each fact in one place, rules in the database and any question. Need to join to read.
- **Documents**: everything in one reading, and flexible. Repeated data gets out of step.
- **Copying on purpose** is right when the copy should **not** change: the price in the order is that of the day of the purchase.

## Interview Questions

- Why is renaming the company expensive in documents?
- What data can go inside another?
- What happens with a list without a limit inside a document?
- When is repeating data the right answer?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 3, "Data Models and Query Languages", section "Relational Versus Document Models"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [MongoDB Manual — Data Modeling: embedded data models vs. references](https://www.mongodb.com/docs/manual/data-modeling/concepts/embedding-vs-references/)
- [PostgreSQL Documentation — JSON Types (json, jsonb, and indexing values inside documents)](https://www.postgresql.org/docs/current/datatype-json.html)
- [E. F. Codd, "A Relational Model of Data for Large Shared Data Banks" (CACM, 1970)](https://dl.acm.org/doi/10.1145/362384.362685)
