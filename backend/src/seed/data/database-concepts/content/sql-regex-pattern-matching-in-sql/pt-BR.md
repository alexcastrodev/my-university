---
version: 1.1
updatedAt: 2026-12-24
title: Regex e Casamento de Padrões em SQL
summary: Expressões regulares em SQL para validar, extrair e contar, o erro de esquecer o começo e o fim e o índice que acelera.
---
## Objective

O `like` acha um pedaço de texto. Uma expressão regular descreve um **formato**: nove dígitos, duas letras e um traço. Esta lição mostra as peças que resolvem a maioria dos casos, o erro de esquecer o começo e o fim e como deixar essa busca rápida.

## Use Cases

- Achar linhas com um telefone no formato errado.
- Extrair um código do meio de um texto.
- Contar quantas vezes uma palavra aparece.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### As peças básicas

| Peça | Significa |
|---|---|
| `[0-9]` | um dígito |
| `{9}` | exatamente 9 vezes |
| `+` | uma vez ou mais |
| `^` e `$` | começo e fim do texto |
| `.` | **qualquer** caractere |
| `\.` | um ponto |

O `~` compara, o `~*` ignora maiúsculas e minúsculas, e o `!~` é a negação.

### Esquecer o começo e o fim

| Teste | Resultado |
|---|---|
| `'xx123xx' ~ '[0-9]{3}'` | verdadeiro |
| `'xx123xx' ~ '^[0-9]{3}$'` | falso |

Sem `^` e `$`, a pergunta é "tem três dígitos em algum lugar?". Para validar, use sempre os dois. Do mesmo jeito, `'axb' ~ 'a.b'` é verdadeiro: o ponto aceita qualquer coisa.

### Ache o que está errado

```sql
select id, phone
from customers
where phone !~ '^[0-9]{9}$' or phone is null;
```

Sem o `or phone is null`, os vazios não aparecem: a comparação com `null` não é verdadeira nem falsa.

Depois, impeça novos erros:

```sql
alter table customers
  add constraint phone_format check (phone ~ '^[0-9]{9}$') not valid;
```

O `not valid` aceita as linhas antigas e verifica as novas. Depois de limpar, rode o `validate constraint`.

### Extraia, troque e conte

```sql
select regexp_substr('invoice 2026-77 paid', '[0-9]+-[0-9]+');       -- 2026-77
select regexp_replace('Silva, Ana', '^(\w+), (\w+)$', '\2 \1');     -- Ana Silva
select regexp_count('banana', 'a');                                 -- 3
select regexp_count('banana', 'ana');                               -- 1
```

A última dá 1, e não 2, porque a contagem não reaproveita letras já usadas.

### A busca pode ser rápida

Em 500.000 linhas, procurando `AB-4999[0-9]{2}$`:

| Índice | Tempo |
|---|---|
| nenhum | 59 ms |
| `gin (text gin_trgm_ops)` | 2 ms |

É o mesmo índice de trigramas que ajuda o `like '%...%'`. Ele precisa de um pedaço de pelo menos 3 caracteres fixos na expressão.

### Uma expressão que vem do usuário

Nunca use o texto do campo de busca diretamente como expressão: um `.` ou um `(` muda o significado, e algumas expressões demoram demais. Use `like` com os caracteres especiais escapados, ou defina um `statement_timeout`.

## Trade-offs

- **Para um texto fixo, o `like` é mais simples,** e todos entendem.
- **Para extrair sempre o mesmo pedaço, crie uma coluna com ele.** Uma busca por igualdade em um índice comum ganha de qualquer expressão.
- **Cada banco tem um dialeto.** O MySQL usa `regexp_like`, e o SQL Server só recebeu essas funções na versão 2025.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 6, "Working with Strings", receitas 6.3, 6.17, p. 109-110, 164-167: doc
- [PostgreSQL Documentation: Pattern Matching (LIKE, SIMILAR TO, POSIX regex, regexp_count)](https://www.postgresql.org/docs/current/functions-matching.html): doc
- [MySQL Reference Manual: Regular Expressions (REGEXP, RLIKE, REGEXP_LIKE, no REGEXP_COUNT)](https://dev.mysql.com/doc/refman/8.4/en/regexp.html): doc
- [Microsoft Learn: LIKE (Transact-SQL), including the [ ] and [^] wildcards](https://learn.microsoft.com/en-us/sql/t-sql/language-elements/like-transact-sql): doc
- [Microsoft Learn: Work with Regular Expressions in SQL Server 2025 (RE2-based REGEXP_* functions)](https://learn.microsoft.com/en-us/sql/relational-databases/regular-expressions/overview): doc
