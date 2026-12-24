---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`like` finds a piece of text. A regular expression describes a **format**: nine digits, two letters and a dash. This lesson shows the pieces that solve most cases, the error of forgetting the beginning and the end, and how to make this search fast.

## Use Cases

- Find rows with a phone in the wrong format.
- Extract a code from the middle of a text.
- Count how many times a word appears.

## Deep Dive

I ran everything with PostgreSQL 17.

### The basic pieces

| Piece | Means |
|---|---|
| `[0-9]` | one digit |
| `{9}` | exactly 9 times |
| `+` | once or more |
| `^` and `$` | beginning and end of the text |
| `.` | **any** character |
| `\.` | a dot |

`~` compares, `~*` ignores uppercase and lowercase, and `!~` is the negation.

### Forgetting the beginning and the end

| Test | Result |
|---|---|
| `'xx123xx' ~ '[0-9]{3}'` | true |
| `'xx123xx' ~ '^[0-9]{3}$'` | false |

Without `^` and `$`, the question is "does it have three digits somewhere?". To validate, always use both. In the same way, `'axb' ~ 'a.b'` is true: the dot accepts anything.

### Find what is wrong

```sql
select id, phone
from customers
where phone !~ '^[0-9]{9}$' or phone is null;
```

Without `or phone is null`, the empty ones do not appear: the comparison with `null` is neither true nor false.

Then prevent new errors:

```sql
alter table customers
  add constraint phone_format check (phone ~ '^[0-9]{9}$') not valid;
```

`not valid` accepts the old rows and verifies the new ones. After cleaning, run `validate constraint`.

### Extract, exchange and count

```sql
select regexp_substr('invoice 2026-77 paid', '[0-9]+-[0-9]+');       -- 2026-77
select regexp_replace('Silva, Ana', '^(\w+), (\w+)$', '\2 \1');     -- Ana Silva
select regexp_count('banana', 'a');                                 -- 3
select regexp_count('banana', 'ana');                               -- 1
```

The last one gives 1, and not 2, because the count does not reuse letters already used.

### The search can be fast

In 500,000 rows, looking for `AB-4999[0-9]{2}$`:

| Index | Time |
|---|---|
| none | 59 ms |
| `gin (text gin_trgm_ops)` | 2 ms |

It is the same trigram index that helps `like '%...%'`. It needs a piece of at least 3 fixed characters in the expression.

### An expression that comes from the user

Never use the text of the search field directly as an expression: a `.` or `(` changes the meaning, and some expressions take too long. Use `like` with the special characters escaped, or define a `statement_timeout`.

## Trade-offs

- **For a fixed text, `like` is simpler** and everyone understands it.
- **To extract always the same piece, create a column with it.** A search by equality in a common index beats any expression.
- **Each database has a dialect.** MySQL uses `regexp_like`, and SQL Server only received these functions in the 2025 version.

## Documentation Links

- Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020) — Chapter 6, "Working with Strings", recipes 6.3, 6.17, p. 109-110, 164-167 — doc
- [PostgreSQL Documentation — Pattern Matching (LIKE, SIMILAR TO, POSIX regex, regexp_count)](https://www.postgresql.org/docs/current/functions-matching.html) — doc
- [MySQL Reference Manual — Regular Expressions (REGEXP, RLIKE, REGEXP_LIKE, no REGEXP_COUNT)](https://dev.mysql.com/doc/refman/8.4/en/regexp.html) — doc
- [Microsoft Learn — LIKE (Transact-SQL), including the [ ] and [^] wildcards](https://learn.microsoft.com/en-us/sql/t-sql/language-elements/like-transact-sql) — doc
- [Microsoft Learn — Work with Regular Expressions in SQL Server 2025 (RE2-based REGEXP_* functions)](https://learn.microsoft.com/en-us/sql/relational-databases/regular-expressions/overview) — doc
