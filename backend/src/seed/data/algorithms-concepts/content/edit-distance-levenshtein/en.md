---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Someone types `algoritimo`. How does the program know that the closest word is `algoritmo`?

By counting changes. The **edit distance**, or Levenshtein distance, is the fewest operations that turn one text into another. There are three: **exchange** a letter, **insert** one, and **delete** one.

| From | To | Distance | Changes |
|---|---|---|---|
| `algoritimo` | `algoritmo` | 1 | delete an `i` |
| `casa` | `massa` | 2 | exchange `c` for `m`, insert an `s` |
| `kitten` | `sitting` | 3 | two exchanges and one insertion |

Comparing one word with **100 thousand** others took 13 ms in Java 25. For many systems, this simple version is enough.

## Use Cases

- "Did you mean...?" in a search or in a command.
- Finding records of the same person written differently.
- Comparing DNA sequences.

## Deep Dive

### Look at the last letter

Like the [longest common subsequence](longest-common-subsequence), compare the ends:

- **Equal**: they cost nothing. Go to the rest.
- **Different**: try the three operations, choose the cheapest, and add 1.

### The table

Each position stores the distance between the beginnings of the two words:

| | - | M | A | S | S | A |
|---|---|---|---|---|---|---|
| **-** | 0 | 1 | 2 | 3 | 4 | 5 |
| **C** | 1 | 1 | 2 | 3 | 4 | 5 |
| **A** | 2 | 2 | 1 | 2 | 3 | 4 |
| **S** | 3 | 3 | 2 | 1 | 2 | 3 |
| **A** | 4 | 4 | 3 | 2 | 2 | 2 |

The first row and the first column are easy: from nothing to `MAS` are 3 insertions. In each of the others, choose the smallest of three:

- diagonal, plus 1 if the letters are different: exchange;
- above, plus 1: delete;
- left, plus 1: insert.

The answer is in the last corner: **2**.

### Only two rows

Each row uses only the one above. So there is no need to store the whole table:

```java
static int distance(String a, String b) {
    int[] above = new int[b.length() + 1], row = new int[b.length() + 1];
    for (int j = 0; j <= b.length(); j++) above[j] = j;      // from nothing: insert j letters
    for (int i = 1; i <= a.length(); i++) {
        row[0] = i;                                          // to nothing: delete i letters
        for (int j = 1; j <= b.length(); j++) {
            int change = above[j - 1] + (a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1);
            row[j] = Math.min(change, 1 + Math.min(above[j], row[j - 1]));
        }
        int[] swap = above; above = row; row = swap;
    }
    return above[b.length()];
}
```

With two texts of 10 thousand letters, it took 99 ms, with two small arrays. The whole table would take 400 MB.

If you need to know **which** changes to make, then you do need the table, to walk backwards.

### To suggest corrections

- **Limit the distance**: for a word of 4 letters, a distance of 3 is another word. Use 1 for short words, and 2 for long ones.
- **Compare the size first**: if the lengths differ by 3, the distance is at least 3. There is no need to calculate.
- **Break ties by use**: among the words at the same distance, suggest the most common one.
- **Millions of words**: use an index. PostgreSQL has `pg_trgm`, and Elasticsearch and Meilisearch already accept typing errors.

## Trade-offs

- **Swapped letters cost 2**: `csaa` for `casa` is a very common typing error. The Damerau-Levenshtein version counts it as 1.
- **Everything costs the same**: for a keyboard, exchanging neighboring keys could cost less. It is easy to change in the code.
- **Letters, not meaning**: `gato` and `pato` are at distance 1. `car` and `automobile` are very far.
- **Accents and emoji**: `charAt` separates some characters into two. Normalize the text first.
- **Long texts**: the time is one size times the other. For documents, compare lines or words.

## Documentation Links

- [Cormen, Leiserson, Rivest, Stein, "Introduction to Algorithms", 4th Edition (MIT Press, 2022)](https://mitpress.mit.edu/9780262046305/introduction-to-algorithms/) — Chapter 14 "Dynamic Programming", Problem 14-5 "Edit distance", pp. 409-411 — book
- [NIST Dictionary of Algorithms and Data Structures — Levenshtein distance](https://xlinux.nist.gov/dads/HTML/Levenshtein.html) — doc
