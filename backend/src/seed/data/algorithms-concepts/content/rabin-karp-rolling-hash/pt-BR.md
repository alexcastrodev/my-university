---
version: 1.1
updatedAt: 2026-12-24
title: "Rabin-Karp: Hashes Rolantes e Busca por Fingerprint"
description: "Para achar os pedaços de 50 letras que se repetem em um texto de 861 mil, bastaram 111 ms. O hash de cada pedaço sai do anterior, em tempo constante. Para uma só palavra, ele é o mais lento."
---
## Objetivo

Você quer saber quais partes de um texto foram **copiadas** de outra parte. São 861 mil pedaços de 50 letras. Comparar cada um com todos os outros seriam 370 bilhões de comparações.

Com um hash de cada pedaço, levou **111 ms** no Java 25, e achou 15.712 lugares que repetem um pedaço anterior.

O segredo é não calcular cada hash do zero. O pedaço que começa na posição 101 é quase igual ao da posição 100: uma letra sai, e outra entra. O **hash deslizante** faz esse ajuste em tempo constante.

Esta lição mostra como isso é feito, e por que ele sempre precisa de uma confirmação.

## Casos de Uso

- Detectar trechos copiados em textos ou em código.
- Sincronizar arquivos, enviando só o que mudou, como faz o `rsync`.
- Dividir um backup em pedaços que não dependem da posição.

## Aprofundamento

### Um número para cada pedaço

Trate o texto como um número. Como no sistema decimal, 472 é 4 × 100 + 7 × 10 + 2. Para ir de `472` a `725` na sequência `4725`:

1. Tire o 4: 472 - 400 = 72.
2. Multiplique por 10: 720.
3. Some o 5: **725**.

São três operações, para um pedaço de qualquer tamanho. Com letras, troque o 10 por outra base, e guarde só o resto da divisão por um primo grande, para o número não crescer.

### O código

```java
static final long MOD = (1L << 31) - 1;            // a large prime number

static int indexOf(String text, String word, long base) {   // base: a random number
    int n = text.length(), m = word.length();
    if (m == 0) return 0;
    if (m > n) return -1;
    long goal = 0, window = 0, first = 1;
    for (int i = 0; i < m; i++) {
        goal = (goal * base + word.charAt(i)) % MOD;
        window = (window * base + text.charAt(i)) % MOD;
        if (i > 0) first = first * base % MOD;     // the weight of the first letter
    }
    for (int i = 0; ; i++) {
        if (window == goal && text.startsWith(word, i)) return i;    // confirm
        if (i + m == n) return -1;
        window = (window + MOD - first * text.charAt(i) % MOD) % MOD;    // the first one leaves
        window = (window * base + text.charAt(i + m)) % MOD;             // a new one enters
    }
}
```

### Dois hashes iguais não garantem nada

Textos diferentes podem ter o mesmo hash. Por isso o código usa o `startsWith` para **confirmar**. Se você tirar isso, um dia ele vai dizer que achou algo que não está lá.

Se os hashes são diferentes, os textos são diferentes com certeza. É isso que economiza trabalho.

### Por que a base é aleatória

Se a base é fixa e conhecida, alguém pode criar muitos textos com o mesmo hash. Cada um obriga uma confirmação, e o seu sistema fica lento. Com uma base sorteada quando o programa começa, isso não pode ser preparado antes.

### Para uma só palavra, não use

No mesmo texto:

| Como | Tempo |
|---|---|
| `indexOf` do Java | 0,11 ms |
| [Horspool](boyer-moore-substring-search) | 0,19 ms |
| [KMP](substring-search-kmp) | 0,94 ms |
| Rabin-Karp | **4,37 ms** |

Há multiplicações e divisões para cada letra. Ele vale a pena quando há **muitas** coisas para procurar: ponha os hashes de 10 mil palavras do mesmo tamanho em um `HashSet`, e cada pedaço do texto é uma consulta.

### Pedaços que resistem a inserções

Se você corta um arquivo a cada 4 KB, inserir uma letra no começo muda **todos** os pedaços. Programas de backup cortam onde o hash deslizante tem um certo valor, por exemplo, terminando em 13 zeros. Assim, o corte depende do conteúdo, e só o pedaço que mudou fica diferente.

## Trade-offs

- **Todas as palavras precisam do mesmo tamanho**: para tamanhos diferentes, use um hash para cada tamanho, ou o Aho-Corasick.
- **Não é um hash de segurança**: é fácil criar dois textos com o mesmo valor. Para garantir integridade, use SHA-256.
- **Estouro**: a conta precisa de `long`, com o primo abaixo de 2³¹. Com `int`, o resultado sairia errado sem avisar.

## Documentation Links

- Robert Sedgewick, Kevin Wayne, *Algorithms*, 4th Edition (Addison-Wesley, 2011) — Section 5.3 "Substring Search", Rabin-Karp fingerprint search, pp. 774-779 — book
- Cormen, Leiserson, Rivest, Stein, *Introduction to Algorithms*, 4th Edition (MIT Press, 2022) — Section 32.2 "The Rabin-Karp Algorithm", pp. 962-966 — book
- [Princeton Algorithms, 4th Ed. — Substring Search (companion site)](https://algs4.cs.princeton.edu/53substring/) — doc
- [HashSet — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/HashSet.html) — doc
