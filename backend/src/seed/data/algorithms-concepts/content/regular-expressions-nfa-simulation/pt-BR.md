---
version: 1.1
updatedAt: 2026-12-24
title: "Expressões Regulares via Simulação de NFA"
description: "Uma expressão regular levou 6,6 segundos para recusar um texto de 51 letras. Outro jeito de executá-la recusou 1 milhão em 116 ms. Por que isso acontece, o que o Java já evita, e como se proteger."
---
## Objetivo

Uma expressão regular com só `a*` oito vezes e um `b`, contra um texto com muitos `a` e um `c` no fim. A resposta é "não". Quanto tempo leva para descobrir? No Java 25:

| Letras `a` no texto | `Pattern` do Java | Simulação, nesta lição |
|---|---|---|
| 20 | 14,5 ms | não medido |
| 30 | 178 ms | não medido |
| 40 | 1.334 ms | não medido |
| 50 | **6.612 ms** | 0,28 ms |
| 1 milhão | não tentei | **116 ms** |

Se um formulário do seu site usa uma expressão assim, uma pessoa consegue ocupar um processador com 50 letras. Esse ataque se chama **ReDoS**.

Esta lição mostra por que isso acontece, o outro jeito de executar uma expressão, e como se proteger.

## Casos de Uso

- Validar o que os usuários enviam.
- Regras em firewalls, roteadores e filtros de log.
- Deixar o usuário escrever a expressão em uma busca.

## Aprofundamento

### Tentar, e voltar atrás

O `Pattern` tenta um caminho. Se falha, volta à última escolha, e tenta outro. É o **backtracking**.

Em `a*a*b`, quantas letras `a` são do primeiro `a*`, e quantas do segundo? Para 50 letras, há 1.326 jeitos de escolher quantas cada um pega. Todos falham, mas ele precisa tentar cada um. Com oito `a*`, são quase 2 bilhões de jeitos.

### Todos os caminhos ao mesmo tempo

O outro jeito não escolhe. Ele guarda **o conjunto** de todos os lugares da expressão onde poderia estar. Para cada letra, calcula o próximo conjunto.

Para `a*b` e o texto `aab`:

| Letra lida | Onde pode estar |
|---|---|
| (início) | no `a*`, ou no `b` |
| `a` | no `a*`, ou no `b` |
| `a` | no `a*`, ou no `b` |
| `b` | no fim: **aceito** |

O conjunto nunca tem mais lugares que o tamanho da expressão. Então o tempo é o tamanho do texto vezes o tamanho da expressão, sempre. É a ideia de Ken Thompson, de 1968.

### O código

Uma versão pequena, com letras, `.` e `*`:

```java
static boolean matches(String pattern, String text) {   // letters, '.' and '*', the whole text
    int m = pattern.length();
    var now = new BitSet();
    add(pattern, 0, now);
    for (char c : text.toCharArray()) {
        var next = new BitSet();
        for (int s = now.nextSetBit(0); s >= 0; s = now.nextSetBit(s + 1))
            if (s < m && (pattern.charAt(s) == '.' || pattern.charAt(s) == c))
                add(pattern, star(pattern, s) ? s : s + 1, next);
        now = next;
    }
    return now.get(m);
}

static boolean star(String p, int s) { return s + 1 < p.length() && p.charAt(s + 1) == '*'; }

static void add(String p, int s, BitSet set) {
    set.set(s);
    if (star(p, s)) add(p, s + 2, set);            // "x*" may be skipped
}
```

Os motores RE2 (usado em Go) e `regex` do Rust funcionam assim. Em Java, existe a biblioteca RE2/J.

### O que o Java já evita

Os exemplos mais famosos de ReDoS são `(a+)+b` e `(a|aa)+b`. No Java 25, eles levaram **menos de 1 ms** com 32 letras. O `Pattern` lembra as posições em que uma repetição já falhou.

Mas isso tem limites. Não ajudou no exemplo acima. E com uma referência a um grupo:

| Expressão | 28 letras | 32 letras |
|---|---|---|
| `(a+)+b` | 0,1 ms | 0,1 ms |
| `(a+)+\1b` | 2,3 s | **mais de 12 s** |

O `\1` quer dizer "o mesmo texto do grupo 1", e a memória das falhas deixa de funcionar. Não confie só em "o Java já resolveu isso".

### Como se proteger

1. **Limite o tamanho do texto** antes da expressão. É o mais simples e o mais eficaz.
2. **Evite repetições vizinhas que aceitam a mesma coisa**: `a*a*`, `\s*\s*`, `.*.*`.
3. **Use repetições possessivas** quando não precisa voltar: `a*+` não devolve letras.
4. **Expressões escritas por usuários**: use RE2/J. Nunca o `Pattern`.
5. **Você precisa de uma expressão?** `startsWith`, `contains` e `split` resolvem muita coisa.

## Trade-offs

- **A simulação é segura, mas tem menos recursos**: não tem `\1` nem, em geral, olhar para a frente e para trás.
- **Em casos simples, o backtracking costuma ser mais rápido**: por isso a maioria das linguagens o usa.
- **Teste a recusa**: o texto que combina é rápido. O perigoso é o texto que **quase** combina.

## Documentation Links

- [Robert Sedgewick, Kevin Wayne — Algorithms, 4th Edition, Section 5.4 "Regular Expressions", pp. 788-809](https://algs4.cs.princeton.edu/54regexp/) — doc
- [Pattern — Java SE 25 API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/regex/Pattern.html) — doc
