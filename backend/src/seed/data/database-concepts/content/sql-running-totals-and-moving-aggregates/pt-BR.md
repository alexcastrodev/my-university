---
version: 1.1
updatedAt: 2026-12-24
title: Totais Acumulados, Produtos Acumulados e Agregações Móveis
summary: O saldo em cada linha, a porcentagem do total e os últimos dias com SUM OVER, e o que muda quando duas linhas têm a mesma data.
---
## Objective

O saldo depois de cada movimento, o total até hoje, a média dos últimos 7 dias: todos usam `sum() over (...)`. Esta lição explica como isso funciona e um detalhe que muda o resultado quando duas linhas têm a mesma data.

## Use Cases

- Mostrar o saldo em cada linha de um extrato.
- Calcular quanto cada produto representa do total.
- Suavizar um gráfico com a média dos últimos dias.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### O `group by` junta, o `over` não

Com `group by`, várias linhas viram uma. Com `over`, cada linha **fica** e recebe a conta ao lado.

```sql
select id, day, amount,
       sum(amount) over (order by day, id) as balance
from movements;
```

### O detalhe das datas iguais

Há dois movimentos no dia 2:

| id | day | amount | `over (order by day)` | `over (order by day, id)` |
|---|---|---|---|---|
| 1 | 01 | 10 | 10 | 10 |
| 2 | 02 | 20 | **60** | 30 |
| 3 | 02 | 30 | **60** | 60 |
| 4 | 05 | 5 | 65 | 65 |

Na primeira forma, as linhas com a mesma data recebem o mesmo total, como se tivessem entrado juntas. Para um extrato, isso está errado. Coloque o `id` no fim do `order by`, para não haver empates.

### Só as últimas linhas, ou os últimos dias

| O que vai dentro do `over` | Significado | Valor para o dia 5 |
|---|---|---|
| `rows between 1 preceding and current row` | esta linha e a anterior | 35 |
| `range between interval '1 day' preceding and current row` | este dia e o anterior | 5 |

Os dias 3 e 4 não tiveram movimento. O `rows` pegou o do dia 2, e o `range` percebeu que não havia nada perto. Para "últimos 7 dias" em uma tabela com buracos, use `range`.

### Porcentagem do total

```sql
select product,
       round(100.0 * amount / sum(amount) over (), 1) as percentage
from sales;
```

Um `over ()` vazio é a tabela inteira. Com `over (partition by category)`, a porcentagem é dentro de cada categoria.

### Filtrar pelo resultado

`where sum(...) over (...) > 15` dá o erro `window functions are not allowed in WHERE`. O `where` roda antes. Use uma subconsulta:

```sql
select * from (
  select id, sum(amount) over (order by id) as total from movements
) x
where total > 15;
```

### A diferença de tempo

Em 20.000 linhas: com `over`, **4 ms**. Com uma subconsulta que soma tudo de novo para cada linha, **9,6 segundos**.

## Trade-offs

- **Para mostrar uma página do extrato, o saldo precisa das linhas anteriores.** Calcule na subconsulta e filtre por fora.
- **Para milhões de movimentos, salve o saldo** no fim de cada dia e some só o que veio depois.
- **Várias colunas com o mesmo `over`:** dê um nome a ele, com `window w as (order by day, id)`.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 7, "Working with Numbers", receitas 7.6, 7.7, 7.8, 7.15, p. 178-182, 196-197: doc
- [PostgreSQL Documentation: Window Functions](https://www.postgresql.org/docs/current/tutorial-window.html): doc
- [MySQL Reference Manual: Window Function Frame Specification](https://dev.mysql.com/doc/refman/8.4/en/window-functions-frames.html): doc
- [Microsoft Learn: OVER Clause (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-over-clause-transact-sql): doc
