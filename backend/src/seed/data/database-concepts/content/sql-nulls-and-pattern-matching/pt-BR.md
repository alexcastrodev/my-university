---
version: 1.1
updatedAt: 2026-12-24
title: Tratando NULLs e Casamento de Padrões em SQL
summary: Como o NULL faz linhas sumirem de um filtro e muda médias, e como buscar uma parte de um texto com um índice.
---
## Objective

`NULL` significa "não sei o valor". Por causa disso, comparações com ele não respondem sim nem não, e linhas somem do resultado sem um erro. Esta lição mostra os casos que mais enganam e como buscar uma parte de um texto sem uma consulta lenta.

## Use Cases

- Descobrir por que um filtro "perdeu" linhas.
- Calcular uma média quando há valores vazios.
- Buscar clientes por uma parte do nome.

## Deep Dive

Rodei tudo com PostgreSQL 17, em uma tabela com 1 milhão de clientes. Em 250.000 deles, a cidade é `NULL`.

### Linhas que somem

Quem **não** é do Porto?

```sql
select count(*) from customers where city <> 'Porto';                  -- 500000
select count(*) from customers where city is distinct from 'Porto';    -- 750000
```

A primeira deixou de fora os 250.000 sem cidade. `NULL <> 'Porto'` não é verdadeiro: é `NULL`, e o `where` só aceita o que é verdadeiro. O `is distinct from` trata o `NULL` como um valor.

Para procurá-los, use `city is null`. `city = null` nunca encontra nada.

### O `NULL` se espalha

| Expressão | Resultado |
|---|---|
| `1 + null` | `NULL` |
| `'a' \|\| null` | `NULL`: o texto inteiro some |
| `concat('a', null)` | `a` |
| `coalesce(null, 0)` | `0` |

### Contagens e médias ignoram o `NULL`

| Expressão | Resultado para 10, `NULL`, 20 |
|---|---|
| `count(*)` | 3 |
| `count(x)` | 2 |
| `avg(x)` | **15** |
| `avg(coalesce(x, 0))` | **10** |

Nenhum resultado está errado. Decida o que o vazio significa: "não respondeu" ou "zero". E o `sum` sem nenhuma linha dá `NULL`, não 0: use `coalesce(sum(x), 0)`.

### Uma coluna `unique` aceita vários `NULL`

Inseri duas linhas com `NULL` em uma coluna `unique`, e ela aceitou as duas. Se só uma pode ficar vazia: `unique nulls not distinct`, a partir do PostgreSQL 15.

### Buscar uma parte do texto

O `%` é qualquer quantidade de caracteres, e o `_` é exatamente um. O `LIKE` diferencia maiúsculas; o `ILIKE` não.

| Busca | Índice | Tempo |
|---|---|---|
| `like 'Customer 99999%'` | `btree (name text_pattern_ops)` | 0,4 ms |
| `like '%99999'` | nenhum que sirva | 21 ms |
| `like '%99999'` | `gin (name gin_trgm_ops)` | 3,8 ms |

Um índice comum funciona como um dicionário: ajuda quando você sabe o **começo**. Para qualquer parte, use a extensão `pg_trgm`:

```sql
create extension pg_trgm;
create index on customers using gin (name gin_trgm_ops);
```

Se o texto vem do usuário, escape o `%` e o `_`. Senão, uma busca por `%` devolve tudo (veja `testing-jdbc-and-spring-jdbc`).

## Trade-offs

- **Use `not null` sempre que o valor for obrigatório.** Cada coluna que aceita `NULL` é um caso a mais em todas as consultas.
- **Um índice com `pg_trgm` é grande e deixa a escrita mais lenta.** Crie só nas colunas que têm uma busca.
- **Para uma busca por palavras, com plurais e relevância, o `LIKE` não basta.** Use a busca textual do PostgreSQL.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 1, "Retrieving Records", receitas 1.11-1.13, p. 11-13: doc
- [PostgreSQL Documentation: Pattern Matching (LIKE, ILIKE)](https://www.postgresql.org/docs/current/functions-matching.html): doc
- [PostgreSQL Documentation: pg_trgm (trigram indexes for fast substring search)](https://www.postgresql.org/docs/current/pgtrgm.html): doc
- [MySQL Reference Manual: Collation and default collations](https://dev.mysql.com/doc/refman/8.0/en/charset-collate.html): doc
- [SQL Server Documentation: ISNULL (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/isnull-transact-sql): doc
- [PostgreSQL/ISO SQL: COALESCE](https://www.postgresql.org/docs/current/functions-conditional.html): doc
