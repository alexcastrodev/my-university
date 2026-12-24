---
version: 1.1
updatedAt: 2026-12-24
title: "Truncamento de Data e Partes de Data"
summary: Como agrupar por mês sem misturar os anos, filtrar um dia usando o índice e o que o fuso horário muda em um relatório.
---
## Objective

Vendas por mês parecem simples: pegue o mês da data e agrupe. No meu teste, isso misturou o janeiro de dois anos. Esta lição mostra a diferença entre `extract` e `date_trunc`, como filtrar por dia usando o índice e o que o fuso horário muda.

## Use Cases

- Agrupar vendas por dia, semana ou mês.
- Filtrar os pedidos de um dia em uma tabela grande.
- Descobrir por que um pedido do dia 1 aparece no mês anterior.

## Deep Dive

Rodei tudo com PostgreSQL 17, com 1 milhão de pedidos de janeiro de 2025 a novembro de 2026.

### O `extract` pega uma parte, o `date_trunc` arredonda

| Função | Para 2026-03-10 | Valores diferentes na tabela |
|---|---|---|
| `extract(month from created_at)` | 3 | **12** |
| `date_trunc('month', created_at)` | 2026-03-01 | **23** |

Com `extract`, o "mês 1" tinha 89.279 pedidos: janeiro de 2025 **mais** janeiro de 2026. Use `date_trunc` para um gráfico ao longo do tempo. Use `extract` quando você quer juntar os anos, como em "qual mês vende mais?".

### Filtre sem perder o índice

| Filtro para um dia | Tempo |
|---|---|
| `date_trunc('day', created_at) = ...` | 86 ms |
| `created_at::date = '2026-03-10'` | 57 ms |
| `created_at >= '2026-03-10' and created_at < '2026-03-11'` | **1 ms** |

Nos dois primeiros, o banco precisa calcular a função para cada linha. No terceiro, a coluna está sozinha, e o índice é usado.

Não use `between '2026-03-10' and '2026-03-11'`: ele inclui a meia-noite do dia 11. Contou 1.441 em vez de 1.440.

### O fuso horário muda o mês

Um pedido feito em Lisboa em 1 de abril, às 00:30:

| Conta | Mês |
|---|---|
| `date_trunc('month', created_at at time zone 'UTC')` | **março** |
| `date_trunc('month', created_at at time zone 'Europe/Lisbon')` | abril |

Se o servidor está em UTC e a empresa em Lisboa, as vendas da primeira hora do dia caem no dia anterior durante o horário de verão. Escreva sempre o fuso nos relatórios. Não dependa da configuração da conexão.

### Semanas no fim do ano

1 de janeiro de 2027 é uma sexta-feira e pertence à semana **53 de 2026** no padrão ISO:

| Formato | Resultado |
|---|---|
| `to_char(d, 'YYYY-IW')` | **2027-53**, uma semana que não existe |
| `to_char(d, 'IYYY-IW')` | 2026-53 |

Use `IYYY` com `IW`. Ou agrupe por `date_trunc('week', d)`, que devolve a segunda-feira.

### Contas úteis

```sql
-- último dia do mês: 2028-02-29
select (date_trunc('month', date '2028-02-10') + interval '1 month - 1 day')::date;

-- blocos de 15 minutos: 10:38 vira 10:30
select date_bin('15 minutes', timestamp '2026-01-01 10:38', timestamp '2026-01-01');
```

## Trade-offs

- **Um índice em `date_trunc('month', created_at)` dá erro com `timestamptz`,** porque o resultado depende do fuso da conexão. Com o fuso como terceiro argumento, o PostgreSQL 17 aceitou.
- **Um mês sem vendas não aparece** no `group by` (veja `sql-quarter-and-calendar-generation`).
- **O `date_trunc` é do PostgreSQL.** O SQL Server tem `datetrunc` desde 2022, e no MySQL é comum usar `date_format`.

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 9, "Date Manipulation", recipes 9.1, 9.2, 9.3, 9.4, p. 240-255] - doc
- [PostgreSQL Documentation: Date/Time Functions and Operators (EXTRACT, date_trunc, make_date)](https://www.postgresql.org/docs/current/functions-datetime.html) - doc
- [MySQL Reference Manual: Date and Time Functions (EXTRACT, LAST_DAY, DAYOFYEAR)](https://dev.mysql.com/doc/refman/8.4/en/date-and-time-functions.html) - doc
- [Microsoft Learn: DATEPART (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/datepart-transact-sql) - doc
- [Microsoft Learn: EOMONTH (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/eomonth-transact-sql) - doc
