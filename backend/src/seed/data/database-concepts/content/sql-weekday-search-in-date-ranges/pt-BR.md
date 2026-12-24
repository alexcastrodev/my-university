---
version: 1.1
updatedAt: 2026-12-24
title: Busca por Dia da Semana em Intervalos de Datas
summary: Como achar sextas, a última sexta do mês e o dia que vende mais, sem errar o número do dia da semana.
---
## Objective

"Todas as sextas do mês", "a última sexta" e "que dia da semana vende mais?" usam o número do dia da semana. Cada função numera de um jeito, e comparar pelo nome pode não achar nada. Esta lição mostra as formas seguras.

## Use Cases

- Listar todas as sextas de um mês.
- Achar a 4ª sexta de novembro.
- Comparar vendas por dia da semana sem ser injusto.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Qual é o número do domingo?

| Função | Segunda | Domingo |
|---|---|---|
| `extract(isodow from d)` | 1 | **7** |
| `extract(dow from d)` | 1 | **0** |
| `to_char(d, 'D')` | 2 | **1** |

Escolha o `isodow` e use só ele. "Fim de semana" vira `isodow >= 6`.

### Não compare pelo nome

`to_char(date '2026-12-25', 'Day') = 'Friday'` é **falso**. A função completa o nome com espaços até 9 caracteres. O `'FMDay'` os remove. Mesmo assim, prefira o número: ele não depende do idioma.

### Listar

```sql
select d::date
from generate_series(date '2026-12-01', date '2026-12-31', interval '1 day') as d
where extract(isodow from d) = 5;
```

Ele devolveu os dias 4, 11, 18 e 25.

### Primeira, última e enésima

```sql
-- primeira e última sexta de dezembro de 2026 (5 = sexta no isodow)
select date '2026-12-01' + (5 - extract(isodow from date '2026-12-01')::int + 7) % 7 as first,
       date '2026-12-31' - (extract(isodow from date '2026-12-31')::int - 5 + 7) % 7 as last;
-- 2026-12-04 e 2026-12-25
```

Para a 4ª sexta, pegue a primeira e some 21 dias: 27 de novembro de 2026. Para a 5ª, verifique se ela ainda está no mesmo mês.

### Que dia vende mais?

Criei pedidos em um ritmo constante, um a cada 3 minutos, em janeiro de 2025:

| Dia | Total |
|---|---|
| Segunda | 1920 |
| Quarta | **2400** |
| Sexta | **2400** |

Parece que a quarta vende 25% mais. Não vende: aquele mês teve **5** quartas e 4 segundas. Compare a média por dia:

```sql
select extract(isodow from created_at) as weekday,
       count(*) as total,
       count(*) / count(distinct created_at::date) as average_per_day
from orders
where created_at >= '2025-01-01' and created_at < '2025-02-01'
group by 1
order by 1;
```

Todas dão 480. Um dia sem nenhum pedido não entra nessa conta: se isso acontece, use um calendário (veja `sql-quarter-and-calendar-generation`).

## Trade-offs

- **O filtro por dia da semana não usa um índice comum.** Filtre também por período. Todas as sextas levaram 39 ms, e só as de um mês, 2,5 ms.
- **O dia da semana depende do fuso horário** quando a coluna é `timestamptz`.
- **No MySQL, o `dayofweek` começa no domingo com 1, e o `weekday`, na segunda com 0.** No SQL Server, o número depende do `datefirst`.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 9, "Date Manipulation", receitas 9.5, 9.6, p. 255-268: doc
- [PostgreSQL Documentation: Date/Time Functions and Operators (EXTRACT: dow, isodow)](https://www.postgresql.org/docs/current/functions-datetime.html): doc
- [MySQL Reference Manual: Date and Time Functions (DAYOFWEEK, WEEKDAY)](https://dev.mysql.com/doc/refman/8.4/en/date-and-time-functions.html): doc
- [Microsoft Learn: DATEPART (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/datepart-transact-sql): doc
- [Microsoft Learn: SET DATEFIRST (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/statements/set-datefirst-transact-sql): doc
