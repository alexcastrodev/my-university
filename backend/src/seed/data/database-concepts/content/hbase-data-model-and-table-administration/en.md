---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

In HBase, I deleted the city "Lisbon" of a customer, and the reading started to show "Porto", which was the previous one. Deleting removed only the last version. This lesson shows how HBase keeps the data, the daily commands, and the results that surprise.

## Use Cases

- Read and write in an existing HBase.
- Choose the column families of a table.
- Understand a filter that returns too many rows.

## Deep Dive

I ran everything in the `hbase shell`, with HBase 2.5.

### The shape of the data

A table is an ordered map. Each value has an address with four parts:

| Part | Example | |
|---|---|---|
| Row key | `ana` | always in order |
| Family | `info` | defined when creating the table |
| Column | `city` | free: each row can have its own |
| Version | date and time | the most recent wins |

```ruby
create 'users', { NAME => 'info', VERSIONS => 3 }, { NAME => 'log', TTL => 86400 }

put 'users', 'ana', 'info:city', 'Porto'
put 'users', 'ana', 'info:city', 'Lisbon'
get 'users', 'ana'
```

There are no types: everything is bytes. An empty column occupies nothing.

A new column is born when writing. A new family, not: `Column family other does not exist`. Have one or two families, separated by use: each one has its own files, `VERSIONS` and `TTL`.

### Read

```ruby
get  'users', 'ana', { COLUMN => 'info:city', VERSIONS => 3 }
scan 'users', { STARTROW => 'u1', STOPROW => 'u2' }
scan 'users', { ROWPREFIXFILTER => 'u1' }
```

The order is of **text**: `u1`, `u10`, `u11`, `u2`. For numbers, fill in with zeros: `u0001`.

The search by key is fast. By another column, HBase reads the entire table. A range of 100 rows took 2 ms; the table of 100,000 by a column, 100 ms, and it grows with the data. There are no secondary indexes: use another table, or Apache Phoenix, which adds SQL.

### Three results that surprise

**1. `delete` removes one version.**

| Command | What it removes |
|---|---|
| `delete 'users', 'ana', 'info:city'` | the last version: "Porto" returned |
| `deleteall 'users', 'ana', 'info:city'` | the entire column |
| `deleteall 'users', 'ana'` | the entire row |

**2. The filter returns rows without the column.** I searched for `n` equal to `u3`, and a row that does not have `n` also came. Pass the two last values:

```ruby
scan 'users', { FILTER => "SingleColumnValueFilter('info', 'n', =, 'binary:u3', true, true)" }
```

**3. The date decides, and not the order of arrival.** I wrote `1` with date 1000 and afterwards `2` with date 500: the reading returned `1`.

### Count

```ruby
incr 'users', 'ana', 'info:visits', 1
```

It adds up in the server, without losing any. Each operation is only guaranteed within **one row**.

### Administer

| Task | Command |
|---|---|
| New family, without stopping | `alter 'users', { NAME => 'extra' }` |
| Delete a table | `disable 'users'`, and then `drop 'users'` |
| Copy before a change | `snapshot 'users', 'users-before'` |
| Recover | `clone_snapshot 'users-before', 'users'` |

`drop` without `disable` gives an error, on purpose. I deleted a table of 100,000 rows, and the snapshot brought them all back in seconds: it does not copy the files, only points to them. For a backup, take it to another place with `ExportSnapshot`.

## Trade-offs

- **Short names:** the key, the family and the column are repeated in each value on the disk. Use `d:t`, and not `measurements:temperature`.
- **The modeling is by search,** as in Cassandra. If you do not know the searches, it is not the time for HBase.

## Documentation Links

- [Eric Redmond and Jim R. Wilson, "Seven Databases in Seven Weeks", 2nd Edition (Pragmatic Bookshelf, 2018) — Chapter 3, "HBase", Introduction and Day 1](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) — doc
- [Apache HBase Reference Guide](https://hbase.apache.org/book.html) — doc
- [Apache HBase Downloads](https://hbase.apache.org/downloads.html) — doc
- [Apache HBase — Project Information](https://hbase.apache.org/project-info.html) — doc
- [Google Cloud Bigtable Documentation](https://cloud.google.com/bigtable/docs) — doc
- [Pinterest Engineering — HBase Deprecation at Pinterest](https://medium.com/pinterest-engineering/hbase-deprecation-at-pinterest-8a99e6c8e6b7) — article
