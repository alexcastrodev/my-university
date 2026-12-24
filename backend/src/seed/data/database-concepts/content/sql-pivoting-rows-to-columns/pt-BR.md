---
version: 1.1
updatedAt: 2026-12-24
title: Pivotando Linhas em Colunas
summary: Como transformar meses em colunas em SQL, por que o crosstab pode pôr um valor no mês errado e quando deixar isso para a tela.
---
## Objective

O banco guarda uma linha por mês, e o relatório quer uma **coluna** por mês. Isso se chama pivotar. Esta lição mostra a forma mais simples, uma função que coloca valores na coluna errada e quando deixar isso para a aplicação.

## Use Cases

- Criar um relatório com os meses nas colunas.
- Transformar uma tabela de "atributo e valor" em colunas comuns.
- Decidir entre pivotar no banco ou na tela.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Uma condição por coluna

```sql
select store,
       sum(amount) filter (where month = 1) as jan,
       sum(amount) filter (where month = 2) as feb,
       sum(amount)                          as total
from sales
group by store;
```

| store | jan | feb | total |
|---|---|---|---|
| A | 15 | 20 | 35 |
| B | `NULL` | 7 | 7 |

Cada coluna soma só as linhas dela. Para zero no lugar de `NULL`, use `coalesce(..., 0)`. No MySQL e no SQL Server, use `sum(case when month = 1 then amount end)`.

Use `sum`, não `max`: a A tinha duas vendas em janeiro, 10 e 5, e o `max` devolveu **10**. O `max` só serve quando há uma única linha por célula.

### O mês que ninguém previu

Quando chegou uma venda de março, a linha da A virou 15, 20 e total **36**. As colunas não somam o total, e não há um erro. Mantenha a coluna `total` calculada sem filtro: é ela que mostra que falta algo.

### O `crosstab` pode enganar

A extensão `tablefunc` tem o `crosstab`. Com um argumento só, ele preenche da esquerda para a direita:

| store | jan | feb |
|---|---|---|
| A | 15 | 20 |
| B | **7** | `NULL` |

O 7 da B é de fevereiro e apareceu em janeiro. Com o segundo argumento, a lista dos meses, fica certo:

```sql
select * from crosstab(
  'select store, month, sum(amount) from sales group by 1, 2 order by 1, 2',
  'values (1), (2)'
) as (store text, jan bigint, feb bigint);
```

### Quando você não conhece as colunas

O SQL precisa conhecer as colunas antes de rodar. Se elas mudam, por exemplo uma por produto, há duas boas saídas:

- devolver linhas (`store, month, amount`) e deixar a tela montar a tabela;
- devolver um JSON por linha:

```sql
select store, jsonb_object_agg(month, total) as months
from (select store, month, sum(amount) as total from sales group by store, month) x
group by store;
-- A | {"1": 15, "2": 20}
```

Montar o SQL com textos do usuário, para criar colunas, abre a porta para SQL injection.

### Atributo e valor

```sql
select person_id,
       max(value) filter (where name = 'email') as email,
       max(value) filter (where name = 'phone') as phone
from attributes
group by person_id;
```

Aqui o `max` está certo, se houver um `unique (person_id, name)`.

## Trade-offs

- **Pivote por último.** Calcule tudo com linhas e transforme só no fim.
- **Para tabelas, mantenha linhas.** Uma coluna por mês na tabela pede um `alter table` todo mês.
- **Planilhas e ferramentas de BI já pivotam,** e deixam o usuário mudar a visão.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 12, "Reporting and Reshaping", receitas 12.1, 12.2, p. 369-377: doc
- [Microsoft Learn: Using PIVOT and UNPIVOT (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/queries/from-using-pivot-and-unpivot): doc
- [PostgreSQL Documentation: tablefunc (crosstab)](https://www.postgresql.org/docs/current/tablefunc.html): doc
- [PostgreSQL Documentation: Aggregate Expressions (FILTER clause)](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-AGGREGATES): doc
