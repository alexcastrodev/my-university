---
version: 1.1
updatedAt: 2026-12-24
title: "Data Encoding Formats and Schema Evolution"
description: "I reused the number of a deleted Protobuf field, and the name of the user appeared as the e-mail, without an error. JSON, Protobuf and Avro in size, and the rules for changing a format with two versions running."
difficulty: Intermediate
readingTime: 6
tags:
  - Data Modeling
  - Serialization
  - API Design
  - Backward Compatibility
prerequisites:
  - Basic JSON/binary format concepts
related:
  - label: "Relational vs. Document Data Models"
    slug: relational-vs-document-data-models
---

## Overview

I deleted the field `name = 2` from a Protobuf message and created `email = 2`. When reading an old message, the program gave `email: "Ana"`. The name became the e-mail, **without any error**.

During a deployment, the old version and the new one run together, and one reads what the other wrote. Messages in a queue and rows in the database can be years old. This lesson compares the formats and shows how to change without breaking.

I ran the tests with Node.js 24, `protobufjs` 7 and `avsc` 5.

## The Size

The same user, with 6 fields:

| Format | 1 user | 1,000 users | 1,000, with gzip |
|---|---|---|---|
| JSON | 121 bytes | 125 KB | 8.5 KB |
| Protobuf | 62 bytes | 60 KB | 6.6 KB |
| Avro | 57 bytes | 54 KB | 6.4 KB |

The binary ones are half the size because they do not repeat the names of the fields. With compression, the advantage falls a lot: on the web, JSON with gzip is almost always enough.

## The Differences

| | JSON | Protobuf | Avro |
|---|---|---|---|
| Can a person read it? | yes | no | no |
| Identifies the field by | name | **number** | **position** |
| To read, you need | nothing | the `.proto` | the schema of **who wrote** |
| Common in | public APIs | gRPC, between services | Kafka, data files |

JSON has its own traps:

| You write | It comes back |
|---|---|
| `9007199254740993` | `9007199254740992` |
| a date | a text |
| `NaN` | `null` |

Large numbers and money should go as text.

Do not use the format of the language itself (`Serializable` in Java, `pickle` in Python) for data that comes from outside. It ties you to one language, and reading a malicious file can execute code.

## Two Versions at the Same Time

```mermaid
flowchart LR
    N1["New version writes"] -->|"forward compatible"| O["Old version reads"]
    O2["Old version writes"] -->|"backward compatible"| N2["New version reads"]
```

- **Backward**: the new code reads the old data. It is always necessary.
- **Forward**: the old code reads the new data. It is necessary during the deployment, and to be able to go back.

## The Rules

| Change | Is it safe? |
|---|---|
| Add an optional field | yes |
| Delete a field that nobody uses any more | yes, reserving the number in Protobuf |
| Rename | in Protobuf yes, in JSON no |
| Change the type | no: create another field |
| Reuse a number or a name | **never** |

In Protobuf, reserve the number of the deleted field. Then the compiler refuses to use it again:

```proto
syntax = "proto3";

message User {
  reserved 2;
  int32 id = 1;
  string email = 3;
}
```

In Avro, every new field needs a **default value**. Without it, reading the old data failed in my test. With it, it worked.

And Avro needs the schema of who wrote. With two fields exchanged of place and without that schema, the name became the e-mail, also without an error. That is why, with Kafka, a **schema registry** is used: it keeps each version and refuses the changes that break.

## The Old Code That Deletes the New

This is the least remembered danger:

1. The new version saves `{id, name, phone}`.
2. The old one reads, changes the name and saves everything.
3. The old one does not know `phone`, and **it disappears**.

It happened in my test with JSON copied field by field, and also with `protobufjs` 7, which discards what it does not know. The official Protobuf libraries preserve it.

To avoid it, save only the field that changed (`UPDATE ... SET name`), and not the whole object.

## How to Change Something Large

To rename or change a type, in separate deployments:

1. Add the new field, and write in **both**.
2. Fill in the new one in the old data.
3. Change the reads to the new one.
4. Stop writing the old one, and only then delete it.

## Trade-offs

- **JSON**: easy to see and to use, larger and without a fixed type.
- **Protobuf**: small and with types, and requires generating code.
- **Avro**: the smallest, and depends on having the right schema.

## Interview Questions

- Why can the number of a Protobuf field never be reused?
- Why does the old code need to read the data of the new one?
- How can an old version delete a new field?
- With gzip, is it still worth changing JSON for Protobuf?

## References

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Chapter 5, "Encoding and Evolution", section "Formats for Encoding Data"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Protocol Buffers Language Guide (proto3) — Updating A Message Type](https://protobuf.dev/programming-guides/proto3/#updating)
- [Protocol Buffers — Encoding (wire format, varints, and field tags)](https://protobuf.dev/programming-guides/encoding/)
- [Apache Avro Specification — Schema Resolution](https://avro.apache.org/docs/1.12.0/specification/#schema-resolution)
