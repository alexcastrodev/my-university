---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Place 12 queens on a 12 by 12 board, so that none attacks another. With one queen per row, there are 12¹² possibilities: **8.9 trillion**. In Java 25, finding all of the 14,200 solutions took 52 ms.

The program did not test everything. When it sees that two queens attack each other, it does not try the rest of the board: it goes back, and tries another place. It is **backtracking**.

| Board | Possibilities | Steps |
|---|---|---|
| 8 × 8 | 16.8 million | 2,057 |
| 10 × 10 | 10 billion | 35,539 |
| 12 × 12 | 8.9 trillion | **856,189** |

This lesson shows the three-step pattern, and how the order of the choices changes everything.

## Use Cases

- Sudoku, crosswords, and other puzzles.
- Setting up schedules with many rules.
- Finding compatible versions of dependencies.

## Deep Dive

### Choose, go on, undo

```java
static int queens(int n) { return place(n, 0, new boolean[n], new boolean[2 * n], new boolean[2 * n]); }

static int place(int n, int row, boolean[] column, boolean[] down, boolean[] up) {
    if (row == n) return 1;                        // every row has a queen: one solution
    int found = 0;
    for (int c = 0; c < n; c++) {
        if (column[c] || down[row - c + n] || up[row + c]) continue;    // attacked: cut here
        column[c] = down[row - c + n] = up[row + c] = true;             // choose
        found += place(n, row + 1, column, down, up);                   // go on
        column[c] = down[row - c + n] = up[row + c] = false;            // undo
    }
    return found;
}
```

The three arrays say which columns and diagonals are already attacked. Each check is immediate.

The line that **undoes** is the most forgotten. Without it, a choice that did not work continues to affect the next ones, and solutions disappear without any error.

### Cut as early as possible

An attack in row 2 discards all the boards that begin like this. The earlier you notice the problem, the larger the piece you avoid.

That is why checking only at the end, with all the queens in place, is not backtracking. It is trying everything.

### Which choice to make first

In Sudoku, you can fill in any empty cell. I tested two orders in a puzzle made to be difficult:

| Next cell | Steps | Time |
|---|---|---|
| The first empty one | 69,175,317 | 4,386 ms |
| The one with the **fewest options** | **45,268** | 137 ms |

It is the same puzzle and the same rules. If a cell has only one option, there is nothing to guess. If it has none, you discover the mistake now, and not a thousand steps later.

```java
static boolean solve(int[][] board) {              // 0 is an empty cell
    int row = -1, col = -1, fewest = 10;
    for (int r = 0; r < 9; r++)
        for (int c = 0; c < 9; c++)
            if (board[r][c] == 0) {
                int options = 0;
                for (int d = 1; d <= 9; d++) if (fits(board, r, c, d)) options++;
                if (options < fewest) { fewest = options; row = r; col = c; }
            }
    if (row == -1) return true;                    // no empty cell: solved
    for (int d = 1; d <= 9; d++)
        if (fits(board, row, col, d)) {
            board[row][col] = d;
            if (solve(board)) return true;
            board[row][col] = 0;                   // undo
        }
    return false;
}

static boolean fits(int[][] board, int row, int col, int digit) {
    for (int i = 0; i < 9; i++)
        if (board[row][i] == digit || board[i][col] == digit
                || board[row / 3 * 3 + i / 3][col / 3 * 3 + i % 3] == digit) return false;
    return true;
}
```

This rule, "first the most difficult", works in almost every problem of this kind.

### When it is not the right tool

- **You want the best, not any one**: use [branch and bound](branch-and-bound), which also cuts what cannot win.
- **The same situations repeat**: store the answers, with [dynamic programming](dynamic-programming-fundamentals).
- **Many rules and large data**: use a ready solver, such as OR-Tools or Choco. They do this with many more cuts.

## Trade-offs

- **The worst case is still exponential**: cutting helps a lot, but guarantees nothing. Put a time limit if the data comes from outside.
- **Undo or copy**: copying the board at each step is simpler and safer, but slower.
- **All or one**: to find only one solution, stop at the first. `solve` does this with the `return true`.
- **The depth is small**: the recursion goes only as deep as the number of choices, so the stack is rarely a problem.

## Documentation Links

- Steven S. Skiena, *The Algorithm Design Manual*, 3rd Edition (Springer, 2020) — Chapter 9, "Combinatorial Search," Section 9.1 "Backtracking" — book
- Donald E. Knuth, "Dancing Links" (2000) — arXiv:cs/0011047 — Algorithm X for the exact cover problem, an efficient backtracking search applied to N-Queens and Sudoku — doc
