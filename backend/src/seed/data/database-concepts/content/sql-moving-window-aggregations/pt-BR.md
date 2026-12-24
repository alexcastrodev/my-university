---
version: 1.1
updatedAt: 2026-12-24
title: Agregações de Janela com Várias Partições e Intervalos Móveis
summary: Como escolher quais linhas entram em cada conta de janela, e por que o last_value não devolve o último valor.
---
## Objective

O `over (...)` tem três partes: quais linhas formam o grupo, em que ordem, e **qual pedaço** do grupo entra na conta. Essa última parte tem um padrão que surpreende: o `last_value()` não devolve o último valor. Esta lição mostra como escolher o pedaço.

## Use Cases

- Comparar cada pessoa com a média do departamento e da empresa.
- Suavizar uma linha com a média dos vizinhos.
- Pegar o primeiro e o último valor de um grupo em cada linha.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Vários grupos na mesma consulta

```sql
select name,
       count(*) over d                      as in_department,
       count(*) over r                      as in_role,
       count(*) over ()                     as in_company,
       salary - round(avg(salary) over d)   as difference_from_average
from employees
window d as (partition by department),
       r as (partition by role);
```

Cada `over` é independente. O `window` dá um nome a ele, para você não repetir.

A conta só vê o que passou pelo `where`. Com `where department = 'TI'`, o `count(*) over ()` deu 2, não 4. Para comparar com a empresa inteira, calcule em uma subconsulta e filtre por fora.

### A surpresa do `last_value`

Salários: 90, 100, 120 e 200.

| Linha | `last_value(salary) over (order by salary)` | com o pedaço completo |
|---|---|---|
| 90 | **90** | 200 |
| 100 | **100** | 200 |
| 120 | **120** | 200 |
| 200 | 200 | 200 |

Com um `order by`, o pedaço padrão vai **do começo até a linha atual**. O último desse pedaço é a própria linha. Diga que você quer tudo:

```sql
last_value(salary) over (order by salary
  rows between unbounded preceding and unbounded following)
```

Ou inverta a ordem e use o `first_value`, que não tem esse problema.

### Escolha o pedaço

Valores de cinco dias: 10, 20, 90, 20, 10. No dia 3:

| Pedaço | Média |
|---|---|
| `rows between 2 preceding and current row` | 40 |
| `rows between 1 preceding and 1 following` | 43,3 |
| o mesmo, com `exclude current row` | 20 |

- **Os dois anteriores e o atual:** para um painel que mostra hoje.
- **Um de cada lado:** para analisar o passado. Não existe para hoje, porque ainda não há um amanhã.
- **`exclude current row`:** compara um valor com os vizinhos. 90 contra 20 mostra que algo estranho aconteceu naquele dia.

`rows between current row and unbounded following` soma o que ainda falta: 150, 140, 120, 30, 10.

### O começo é diferente

No primeiro dia, a "média de 3 dias" usa só um. Se isso pode enganar alguém, deixe vazio:

```sql
case when count(*) over w = 3 then avg(amount) over w end
...
window w as (order by day rows between 2 preceding and current row)
```

### Porcentagem por grupo

A janela também funciona em cima de um `group by`:

```sql
select department, sum(salary),
       round(100.0 * sum(salary) / sum(sum(salary)) over (), 1) as percentage
from employees
group by department;      -- RH 56.9, TI 43.1
```

## Trade-offs

- **O `count(distinct ...) over` não existe** no PostgreSQL: `DISTINCT is not implemented for window functions`. Use uma subconsulta.
- **Cada ordem diferente pede mais uma ordenação.** Reaproveite o mesmo `window` quando puder.
- **O `rows` conta linhas, e o `range` olha valores.** Veja a diferença em `sql-running-totals-and-moving-aggregates`.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 12, "Reporting and Reshaping", receitas 12.18, 12.19, p. 420-429: doc
- [PostgreSQL Documentation: Window Function Calls (frame_clause: ROWS, RANGE, GROUPS, EXCLUDE)](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-WINDOW-FUNCTIONS): doc
- [MySQL Reference Manual: Window Function Frame Specification](https://dev.mysql.com/doc/refman/8.4/en/window-functions-frames.html): doc
- [Microsoft Learn: OVER Clause (Transact-SQL): ROWS or RANGE and its limitations](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-over-clause-transact-sql): doc
- [Microsoft Learn: WINDOW clause (Transact-SQL), SQL Server 2022+](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-window-transact-sql): doc
