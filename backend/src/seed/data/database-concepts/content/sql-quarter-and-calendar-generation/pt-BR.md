---
version: 1.1
updatedAt: 2026-12-24
title: Gerando Calendários e Limites de Trimestres
summary: Como mostrar zero nos meses sem vendas, criar vencimentos e calcular trimestres com o generate_series.
---
## Objective

Um mês sem vendas não aparece no `group by`, porque não há linhas para agrupar. O gráfico liga novembro a fevereiro como se fossem vizinhos. Esta lição mostra como criar os dias, meses e trimestres que faltam, com o `generate_series`.

## Use Cases

- Mostrar zero nos meses sem vendas.
- Calcular o começo e o fim de um trimestre.
- Criar uma lista de vencimentos.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Os meses que somem

De outubro a janeiro, só com `group by`: 2 linhas. Primeiro o calendário, depois os dados:

```sql
select m.month::date, count(o.id) as orders
from generate_series(date '2026-10-01', date '2027-01-01', interval '1 month') as m(month)
left join orders o
       on o.created_at >= m.month
      and o.created_at <  m.month + interval '1 month'
group by m.month
order by m.month;
```

| month | orders |
|---|---|
| 2026-10-01 | 44700 |
| 2026-11-01 | 36641 |
| 2026-12-01 | **0** |
| 2027-01-01 | **0** |

Dois cuidados:

- conte `o.id`, e não `*`, que contaria 1 nos meses vazios;
- um filtro nos pedidos vai no `on`. No `where`, ele tira de novo os meses vazios.

### Não comece no dia 31

```sql
select g::date
from generate_series(date '2026-01-31', date '2026-05-31', interval '1 month') as g;
-- 01-31, 02-28, 03-28, 04-28, 05-28
```

Cada valor é calculado a partir do anterior, e depois de fevereiro o 31 vira 28. Para vencimentos, multiplique a partir da data inicial:

```sql
select (date '2026-01-31' + i * interval '1 month')::date
from generate_series(0, 4) as i;
-- 01-31, 02-28, 03-31, 04-30, 05-31
```

### Trimestres

Para 2026-12-24:

| Conta | Resultado |
|---|---|
| `extract(quarter from d)` | 4 |
| `date_trunc('quarter', d)` | 2026-10-01 |
| `date_trunc('quarter', d) + interval '3 months'` | 2027-01-01 |
| `to_char(d, 'YYYY-"Q"Q')` | 2026-Q4 |

Para filtrar um trimestre, use o começo deste e o começo do próximo:

```sql
where created_at >= date_trunc('quarter', date '2026-12-24')
  and created_at <  date_trunc('quarter', date '2026-12-24') + interval '3 months'
```

Com "até 31 de dezembro", o que aconteceu durante o dia 31 pode ficar de fora, porque `'2026-12-31'` significa meia-noite.

A partir do ano e do número do trimestre, o primeiro dia é `make_date(2026, (3 - 1) * 3 + 1, 1)`: 1 de julho.

### O tipo do resultado

O `generate_series` com `date` devolve `timestamp with time zone`. Converta com `::date`, para não carregar um fuso horário sem perceber.

### Se você usa muito, salve

Uma tabela com uma linha por dia, com mês, trimestre, feriado e ano fiscal, deixa as consultas mais curtas e dá a todos a mesma regra (veja `sql-business-day-calculations`).

## Trade-offs

- **Muitas empresas têm um ano fiscal que não começa em janeiro.** O `quarter` não sabe disso. Coloque-o na tabela de calendário.
- **Para um gráfico hora a hora de um ano, são 8.760 linhas.** Crie só o intervalo que a tela mostra.
- **No MySQL, use um `with` recursivo.** O SQL Server 2022 tem `generate_series` só para números: some-os a uma data com `dateadd`.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 9, "Date Manipulation", receitas 9.7, 9.8, 9.9, p. 268-293: doc
- [PostgreSQL Documentation: Set Returning Functions (generate_series)](https://www.postgresql.org/docs/current/functions-srf.html): doc
- [MySQL Reference Manual: WITH (Common Table Expressions), recursive date series and cte_max_recursion_depth](https://dev.mysql.com/doc/refman/8.4/en/with.html): doc
- [Microsoft Learn: GENERATE_SERIES (Transact-SQL), SQL Server 2022+](https://learn.microsoft.com/en-us/sql/t-sql/functions/generate-series-transact-sql): doc
