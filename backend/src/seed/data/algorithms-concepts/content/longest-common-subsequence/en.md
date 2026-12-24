---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

You changed a file. `git diff` shows only the lines that changed. How does it know which ones stayed?

It looks for the largest part that the two versions have in common, **in the same order**, even with other things in the middle. It is the **longest common subsequence**. What is left over in the old version was removed. What is left over in the new one was added.

Trying all the possibilities does not work. Measured in Java 25, with two random texts:

| Letters in each | Calls, trying everything | Positions in the table |
|---|---|---|
| 12 | 2,836,315 | 144 |
| 14 | 40,257,860 | 196 |
| 16 | **758,086,233** | **256** |

This lesson shows how to fill in the table, and how to extract the answer from it.

## Use Cases

- Showing the difference between two versions of a file.
- Comparing DNA sequences.
- Merging changes made by two people.

## Deep Dive

### Look at the last letter

Compare `CASA` and `CAIXA`. Look only at the end of each one:

- **The letters are equal** (A and A): it is part of the answer. Solve the rest without them, and add 1.
- **They are different**: one of the two is not useful. Remove one, then the other, and keep the best.

The same pairs of pieces appear many times. So it is a case for [dynamic programming](dynamic-programming-fundamentals).

### The table

Each position stores the size of the answer for the beginning of each word:

| | - | C | A | I | X | A |
|---|---|---|---|---|---|---|
| **-** | 0 | 0 | 0 | 0 | 0 | 0 |
| **C** | 0 | 1 | 1 | 1 | 1 | 1 |
| **A** | 0 | 1 | 2 | 2 | 2 | 2 |
| **S** | 0 | 1 | 2 | 2 | 2 | 2 |
| **A** | 0 | 1 | 2 | 2 | 2 | 3 |

When the letters are equal, it is the value of the diagonal plus 1. When not, the greatest between the one above and the one on the left. The answer is in the last corner: **3**, which is `CAA`.

### The code

```java
static String lcs(String a, String b) {
    int[][] size = new int[a.length() + 1][b.length() + 1];
    for (int i = 1; i <= a.length(); i++)
        for (int j = 1; j <= b.length(); j++)
            size[i][j] = a.charAt(i - 1) == b.charAt(j - 1)
                    ? size[i - 1][j - 1] + 1
                    : Math.max(size[i - 1][j], size[i][j - 1]);

    var out = new StringBuilder();                 // walk back from the last cell
    for (int i = a.length(), j = b.length(); i > 0 && j > 0; ) {
        if (a.charAt(i - 1) == b.charAt(j - 1)) { out.append(a.charAt(i - 1)); i--; j--; }
        else if (size[i - 1][j] >= size[i][j - 1]) i--;
        else j--;
    }
    return out.reverse().toString();
}
```

The second part starts from the last corner and goes back by the same path: on a diagonal, the letter is part of the answer.

### From letters to diff

Exchange the letters for lines, and you have a `diff`. The lines in the answer did not change. The others receive `-` or `+`.

`git` uses another algorithm by default, by Myers, which looks for the same thing but is fast when the two files are **almost equal**. That is the usual case.

There can be more than one answer of the same size. That is why a `diff` is sometimes correct and strange: it marks the `}` of another method. Try `git diff --histogram`.

### The memory

Two texts of 10 thousand letters took 340 ms, but the table takes **400 MB**. If you only want the size, two rows are enough. To have the text too, with little memory, look for Hirschberg's algorithm.

Before anything else, remove the beginning and the end that are equal. In real files, almost everything goes away.

## Trade-offs

- **Subsequence is not a stretch**: a stretch is without gaps. `CAA` is not together in either word.
- **Time**: one size times the other. Doubling both texts makes it 4 times slower.
- **It does not see a change or a move**: a changed line appears as removed and added. For letters, see [edit distance](edit-distance-levenshtein).
- **Compare numbers, not lines**: exchange each different line for a number before starting. The comparison becomes much cheaper.

## Documentation Links

- Cormen, Leiserson, Rivest, Stein, "Introduction to Algorithms", 4th Edition (MIT Press, 2022) — Chapter 14 "Dynamic Programming", Section 14.4 "Longest common subsequence", pp. 393-399 — book
- [GNU diffutils manual — How diff Works](https://www.gnu.org/software/diffutils/manual/diffutils.html) — doc
