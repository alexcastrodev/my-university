---
version: 1.1
updatedAt: 2026-12-24
title: "Backtracking: Escolher, Recursar, Desfazer"
description: "Colocar 12 damas em um tabuleiro tem 8,9 trilhões de possibilidades, e bastaram 856 mil passos. Em um Sudoku difícil, escolher a célula certa cortou os passos de 69 milhões para 45 mil. Como tentar, voltar, e cortar cedo."
---
## Objetivo

Coloque 12 damas em um tabuleiro de 12 por 12, sem que nenhuma ataque outra. Com uma dama por linha, são 12¹² possibilidades: **8,9 trilhões**. No Java 25, achar todas as 14.200 soluções levou 52 ms.

O programa não testou tudo. Quando vê que duas damas se atacam, ele não tenta o resto do tabuleiro: volta, e tenta outro lugar. É o **backtracking**.

| Tabuleiro | Possibilidades | Passos |
|---|---|---|
| 8 × 8 | 16,8 milhões | 2.057 |
| 10 × 10 | 10 bilhões | 35.539 |
| 12 × 12 | 8,9 trilhões | **856.189** |

Esta lição mostra o padrão de três passos, e como a ordem das escolhas muda tudo.

## Casos de Uso

- Sudoku, palavras cruzadas, e outros quebra-cabeças.
- Montar horários com muitas regras.
- Achar versões compatíveis de dependências.

## Aprofundamento

### Escolher, seguir, desfazer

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

Os três arrays dizem quais colunas e diagonais já estão atacadas. Cada conferência é imediata.

A linha que **desfaz** é a mais esquecida. Sem ela, uma escolha que não deu certo continua afetando as próximas, e soluções somem sem nenhum erro.

### Corte o mais cedo possível

Um ataque na linha 2 descarta todos os tabuleiros que começam assim. Quanto antes você percebe o problema, maior o pedaço que evita.

Por isso, conferir só no fim, com todas as damas no lugar, não é backtracking. É tentar tudo.

### Qual escolha fazer primeiro

No Sudoku, você pode preencher qualquer célula vazia. Testei duas ordens em um jogo feito para ser difícil:

| Próxima célula | Passos | Tempo |
|---|---|---|
| A primeira vazia | 69.175.317 | 4.386 ms |
| A que tem **menos opções** | **45.268** | 137 ms |

É o mesmo jogo e as mesmas regras. Se uma célula só tem uma opção, não há o que adivinhar. Se não tem nenhuma, você descobre o erro agora, e não mil passos depois.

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

Essa regra, "primeiro o mais difícil", funciona em quase todo problema desse tipo.

### Quando não é a ferramenta certa

- **Você quer a melhor, e não uma qualquer**: use [branch and bound](branch-and-bound), que também corta o que não pode ganhar.
- **As mesmas situações se repetem**: guarde as respostas, com [programação dinâmica](dynamic-programming-fundamentals).
- **Muitas regras e dados grandes**: use um solver pronto, como OR-Tools ou Choco. Eles fazem isso com muito mais cortes.

## Trade-offs

- **O pior caso continua exponencial**: cortar ajuda muito, mas não garante nada. Ponha um limite de tempo se os dados vêm de fora.
- **Desfazer ou copiar**: copiar o tabuleiro a cada passo é mais simples e seguro, mas mais lento.
- **Todas ou uma**: para achar só uma solução, pare na primeira. O `solve` faz isso com o `return true`.
- **A profundidade é pequena**: a recursão só vai até o número de escolhas, então a pilha raramente é um problema.

## Documentation Links

- Steven S. Skiena, *The Algorithm Design Manual*, 3ª Edição (Springer, 2020) — Capítulo 9, "Combinatorial Search," Seção 9.1 "Backtracking" — book
- Donald E. Knuth, "Dancing Links" (2000) — arXiv:cs/0011047 — Algorithm X para o problema de cobertura exata, uma busca eficiente por backtracking aplicada a N-Queens e Sudoku — doc
