---
version: 1.1
updatedAt: 2026-12-24
title: "Aritmética de Data: Deslocando Datas e Medindo Intervalos"
summary: Idade, vencimentos mensais e horas entre dois momentos: contas com datas que acertam, e por que dividir por 365 falha.
---
## Objective

Quantos anos uma pessoa tem? Quando vence uma assinatura que começou em 31 de janeiro? Quantas horas tem um dia? Contas com datas têm respostas que dependem do calendário, e dividir por 365 erra. Esta lição mostra as contas certas e as armadilhas.

## Use Cases

- Calcular a idade e o tempo de empresa.
- Calcular o próximo vencimento de uma assinatura mensal.
- Medir quantos dias ou horas passaram.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Subtrair

| Conta | Resultado | Tipo |
|---|---|---|
| `date '2026-03-01' - date '2026-02-01'` | 28 | inteiro |
| `timestamp '2026-03-01 10:00' - timestamp '2026-02-01'` | 28 days 10:00:00 | interval |

De 1 de janeiro às 23:59 até 2 de janeiro às 00:01, passaram só 2 minutos:

- subtraindo os `timestamp`, há **0** dias completos;
- convertendo antes para `date`, há **1** dia de diferença.

Os dois estão certos. "Quantas vezes passou da meia-noite?" e "quantos períodos de 24 horas?" são perguntas diferentes.

### Idade

Nascimento em 2000-12-25, no dia 2026-12-24:

| Conta | Resultado |
|---|---|
| `(today - birth) / 365` | **26**, errado |
| `extract(year from age(today, birth))` | 25 |

O aniversário é amanhã. Os anos bissextos acumularam dias, e a divisão por 365 se adiantou.

### Somar meses

`date '2026-01-31' + interval '1 month'` dá 28 de fevereiro. O banco usa o último dia quando o dia não existe. Mas a ordem importa:

| Conta | Resultado |
|---|---|
| 31/01 + 1 mês + 1 mês | **28/03** |
| 31/01 + 2 meses | 31/03 |
| 31/01 + 30 (dias) | 02/03 |

Em uma assinatura, não calcule cada vencimento a partir do anterior: o cliente do dia 31 vira cliente do dia 28 para sempre. Salve a data inicial e some N meses a ela.

### Um dia nem sempre tem 24 horas

Em Lisboa, o relógio adiantou em 29 de março de 2026. Partindo do dia 28 ao meio-dia:

| Conta | Resultado |
|---|---|
| `+ interval '1 day'` | dia 29 às 12:00 |
| `+ interval '24 hours'` | dia 29 às **13:00** |

Aquele dia teve 23 horas. Para "amanhã na mesma hora", use `1 day`. Para "expira em 24 horas", use `24 hours`. Isso só acontece com `timestamptz`, que conhece o fuso horário.

### Transforme um intervalo em número

```sql
select extract(epoch from (finished_at - started_at)) / 3600 as hours
from tasks;
```

O `extract(epoch ...)` dá o total em segundos. O `extract(hour from ...)` pega só a parte das horas: em "2 dias e 3 horas", ele é 3, e não 51.

Do mesmo jeito, para 63 dias, `extract(day from age(...))` devolveu **4**: eram "2 meses e 4 dias".

## Trade-offs

- **Um índice é usado em `created_at > now() - interval '7 days'`,** mas não em `now() - created_at < interval '7 days'`. Deixe a coluna sozinha de um lado.
- **Quem nasceu em 29 de fevereiro** faz aniversário no dia 28 ou em 1 de março, conforme o país. No PostgreSQL, em 2027-02-28, o `age` ainda deu 2 anos a quem nasceu em 2024-02-29.
- **O MySQL tem `timestampdiff`, e o SQL Server, `datediff`.** O segundo conta mudanças: de 31 de dezembro a 1 de janeiro há 1 "ano".

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 8, "Date Arithmetic", recipes 8.1, 8.2, 8.4, 8.5, p. 205-220] - doc
- [PostgreSQL Documentation: Date/Time Functions and Operators (interval arithmetic, age(), EXTRACT, date_add)](https://www.postgresql.org/docs/current/functions-datetime.html) - doc
- [MySQL Reference Manual: Date and Time Functions (DATE_ADD, DATEDIFF, TIMESTAMPDIFF)](https://dev.mysql.com/doc/refman/8.4/en/date-and-time-functions.html) - doc
- [Microsoft Learn: DATEDIFF (Transact-SQL): datepart boundaries crossed](https://learn.microsoft.com/en-us/sql/t-sql/functions/datediff-transact-sql) - doc
- [Microsoft Learn: DATEADD (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/dateadd-transact-sql) - doc
- [Microsoft Learn: DATEDIFF_BIG (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/datediff-big-transact-sql) - doc
