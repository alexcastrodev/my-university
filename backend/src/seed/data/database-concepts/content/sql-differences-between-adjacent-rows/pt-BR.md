---
version: 1.1
updatedAt: 2026-12-24
title: "Diferenças Entre Linhas Adjacentes e Preenchendo Lacunas"
summary: Como comparar cada linha com a anterior usando o LAG, três erros que dão um número errado e como preencher valores vazios.
---
## Objective

"Quanto mudou desde o mês passado?" Para responder, cada linha precisa ver a anterior. É isso que o `lag()` faz. Esta lição mostra três erros que dão um número errado sem um erro e como preencher valores vazios com o último conhecido.

## Use Cases

- Calcular o crescimento de cada mês.
- Ver quantos dias passaram entre duas compras de um cliente.
- Preencher os buracos de um sensor.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### A linha anterior

```sql
select customer, day, balance,
       balance - lag(balance) over (partition by customer order by day) as change
from balances
order by customer, day;
```

| customer | day | balance | change |
|---|---|---|---|
| Ana | 01-01 | 100 | `NULL` |
| Ana | 02-01 | 150 | 50 |
| Ana | 04-01 | 120 | -30 |
| Bia | 01-01 | 10 | `NULL` |
| Bia | 02-01 | 30 | 20 |

O `lead()` faz o mesmo com a próxima linha. A primeira linha de cada cliente não tem anterior: o `NULL` significa "não há com o que comparar".

### Erro 1: esquecer o `partition by`

Sem ele, a primeira linha da Bia é comparada com a última da Ana: a mudança sai **-110**. O número parece possível, e ninguém percebe.

### Erro 2: filtrar antes de calcular

Quero mostrar só de fevereiro em diante:

| Onde está o filtro | Mudança da Ana em fevereiro |
|---|---|
| `where` na mesma consulta | `NULL` |
| `where` por fora, em uma subconsulta | 50 |

O `where` roda primeiro, tira janeiro, e fevereiro fica sem anterior.

### Erro 3: "linha anterior" não é "mês anterior"

A Ana não tem março. A mudança de abril é comparada com fevereiro, 59 dias antes. Se isso importa, calcule também `day - lag(day) over (...)`, ou crie os meses que faltam com `generate_series` (veja `sql-quarter-and-calendar-generation`).

### Porcentagem de crescimento

```sql
select round(100.0 * (balance - previous) / nullif(previous, 0), 1) as growth
```

O `nullif` troca 0 por `NULL` e evita o erro de divisão por zero. Crescer "a partir de zero" não tem uma porcentagem.

### Preencha com o último valor conhecido

Um sensor enviou 20, vazio, vazio, 22, vazio:

```sql
select hour, temperature,
       first_value(temperature) over (partition by grp order by hour) as filled
from (
  select *, count(temperature) over (order by hour) as grp
  from readings
) x;
```

O resultado: 20, 20, 20, 22, 22. O truque está no `count(temperature)`: ele ignora os vazios, então só aumenta quando chega um valor. Cada valor e os vazios depois dele formam um grupo.

Em outros bancos, `lag(...) ignore nulls` faz isso diretamente. O PostgreSQL 17 não aceita.

## Trade-offs

- **O `order by` dentro do `over` não pode ter empates.** Com duas linhas no mesmo dia, a "anterior" pode ser qualquer uma. Acrescente o `id`.
- **Um índice em `(customer, day)`** evita ordenar a tabela inteira.
- **Preencher é inventar.** Marque na tela o que foi medido e o que foi repetido.

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 10, "Working with Ranges", recipes 10.2, 10.4, p. 317-323, 326-330] - doc
- [PostgreSQL Documentation: Window Functions (lag, lead, first_value, last_value; RESPECT/IGNORE NULLS not implemented)](https://www.postgresql.org/docs/current/functions-window.html) - doc
- [MySQL Reference Manual: Window Function Descriptions (LAG/LEAD literal offset, null_treatment restrictions)](https://dev.mysql.com/doc/refman/8.4/en/window-function-descriptions.html) - doc
- [Microsoft Learn: LAG (Transact-SQL): expression offsets and IGNORE NULLS (SQL Server 2022+)](https://learn.microsoft.com/en-us/sql/t-sql/functions/lag-transact-sql) - doc
- [Microsoft Learn: LAST_VALUE (Transact-SQL): IGNORE NULLS and default frame behavior](https://learn.microsoft.com/en-us/sql/t-sql/functions/last-value-transact-sql) - doc
