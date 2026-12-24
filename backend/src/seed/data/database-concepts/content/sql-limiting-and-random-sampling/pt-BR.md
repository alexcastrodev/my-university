---
version: 1.1
updatedAt: 2026-12-24
title: Limitando e Amostrando Aleatoriamente Resultados de Consultas
summary: Por que o LIMIT sem ORDER BY muda sozinho, o que acontece com empates e quatro formas de sortear linhas, com os tempos.
---
## Objective

O `LIMIT` devolve só algumas linhas. Parece simples, mas sem `ORDER BY` o resultado pode mudar de um momento para outro. Esta lição mostra isso acontecendo e compara quatro formas de sortear linhas em uma tabela com um milhão.

## Use Cases

- Mostrar os 10 pedidos mais recentes.
- Sortear alguns clientes para uma conferência.
- Ver algumas linhas de uma tabela grande sem esperar.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### `LIMIT` sem `ORDER BY` muda sozinho

```sql
select id from t limit 3;            -- 1, 2, 3
update t set v = 'b' where id = 1;
select id from t limit 3;            -- 2, 3, 4
```

Só mudei outra coluna, e a linha 1 sumiu do resultado. Sem uma ordem, o banco devolve o que encontra primeiro. Sempre escreva o `ORDER BY` junto com o `LIMIT`.

E a ordem não pode ter empates. Se duas linhas têm a mesma data, acrescente o `id` para desempatar: `order by created_at desc, id desc`. Sem isso, uma linha pode aparecer em duas páginas, e outra em nenhuma.

### Quando um empate importa

Notas: Ana 10, Bia 9, Caio 9, Duda 8. Quem são os dois melhores?

```sql
select name from grades order by grade desc limit 2;
-- Ana, Bia

select name from grades order by grade desc fetch first 2 rows with ties;
-- Ana, Bia, Caio
```

O `LIMIT` cortou o Caio sem avisar. O `WITH TIES` inclui quem empatou com o último.

### Sortear linhas, em uma tabela com 1 milhão

| Forma | Tempo | Detalhe |
|---|---|---|
| `order by random() limit 10` | 68 ms | exato, mas lê e sorteia todas as linhas |
| `tablesample bernoulli (0.001)` | 12 ms | lê tudo; a quantidade varia: pedi cerca de 10, vieram 14 |
| `tablesample system (0.01)` | 0,4 ms | sorteia **blocos**: linhas vizinhas vêm juntas |
| um `id` ao acaso com um índice | 0,3 ms | uma linha; ids depois de buracos têm mais chance |

Para uma tabela pequena, use `order by random()`. Para uma olhada rápida em uma tabela grande, `tablesample system`. Para estatísticas, `bernoulli`.

### Não pule muitas linhas

`offset 900000 limit 10` levou 37 ms, e `where id > 900000 limit 10`, 0,3 ms. O `offset` lê e descarta tudo o que vem antes (veja `sql-pagination-top-n-and-extremes-per-group`).

### Em outros bancos

| Banco | Forma |
|---|---|
| MySQL | `limit 5` |
| SQL Server | `select top (5) ...` ou `offset 0 rows fetch next 5 rows only` |
| Oracle | `fetch first 5 rows only` |

## Trade-offs

- **O `LIMIT` não deixa toda consulta rápida.** Se não há um índice na ordem que você pediu, o banco ordena tudo antes de cortar.
- **O `tablesample` sorteia antes do `where`.** Com um filtro, podem sobrar poucas linhas ou nenhuma.
- **Uma API precisa ter um limite máximo.** Sem ele, um cliente pede um milhão de linhas.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 1, "Retrieving Records", receitas 1.9 "Limiting the Number of Rows Returned" e 1.10 "Returning n Random Records from a Table", p. 8-11: doc
- [PostgreSQL Documentation: SELECT (LIMIT/OFFSET, FETCH, TABLESAMPLE)](https://www.postgresql.org/docs/current/sql-select.html): doc
- [PostgreSQL Documentation: Table Sampling Methods (BERNOULLI, SYSTEM)](https://www.postgresql.org/docs/current/tablesample-method.html): doc
- [MySQL Reference Manual: SELECT Statement (LIMIT only, no FETCH/TABLESAMPLE)](https://dev.mysql.com/doc/refman/8.0/en/select.html): doc
- [SQL Server Documentation: ORDER BY (OFFSET/FETCH)](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-order-by-clause-transact-sql): doc
- [SQL Server Documentation: FROM clause (TABLESAMPLE)](https://learn.microsoft.com/en-us/sql/t-sql/queries/from-transact-sql): doc
