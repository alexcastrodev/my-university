---
version: 1.1
updatedAt: 2026-12-24
title: "Lacunas de Data, Datas Faltantes, e Faixas com Sobreposição"
summary: A condição certa para achar reservas em conflito, como o próprio banco pode recusá-las e como listar os horários livres.
---
## Objective

"A sala está livre das 10:15 às 10:40?" A consulta que a maioria escreve perde parte dos conflitos. Esta lição mostra a condição certa, que cabe em duas linhas, como fazer o próprio banco recusar o conflito e como calcular os horários livres.

## Use Cases

- Impedir duas reservas para a mesma sala.
- Achar registros com períodos que se sobrepõem.
- Mostrar os horários livres de um dia.

## Deep Dive

Rodei tudo com PostgreSQL 17. Há três reservas que tocam o intervalo das 10:15 às 10:40: uma das 10:00 às 11:00, uma das 10:30 às 10:45 e uma das 9:00 às 13:00.

### A condição

| Condição | Conflitos achados |
|---|---|
| o começo ou o fim cai dentro do pedido (`between`) | **1 de 3** |
| começa antes do fim **e** termina depois do começo | 3 de 3 |

A primeira não vê as reservas que começam antes e terminam depois. A certa:

```sql
select id from bookings
where room = 1
  and starts_at < timestamp '2026-01-01 10:40'    -- o fim do pedido
  and ends_at   > timestamp '2026-01-01 10:15';   -- o começo do pedido
```

Para achar todos os conflitos de uma tabela, use a mesma condição em um `join` da tabela com ela mesma, com `a.id < b.id`, para não repetir cada par.

### `<` ou `<=`?

Uma reserva que termina às 11:00 e outra que começa às 11:00 não entram em conflito. Com `<`, elas passam. Com `<=`, o meu teste mostrou um conflito a mais. Para diárias de hotel, em que a saída e a entrada são na mesma data, vale a mesma regra.

### Verificar e inserir não basta

Duas pessoas podem verificar ao mesmo tempo, as duas veem que está livre, e as duas inserem. Deixe o banco recusar:

```sql
create extension if not exists btree_gist;

create table bookings (
  room   int,
  period tstzrange,
  exclude using gist (room with =, period with &&)
);
```

```sql
insert into bookings values (1, '[2026-01-01 10:00, 2026-01-01 11:00)');  -- ok
insert into bookings values (1, '[2026-01-01 11:00, 2026-01-01 12:00)');  -- ok, só encosta
insert into bookings values (1, '[2026-01-01 10:30, 2026-01-01 10:40)');  -- erro
```

O erro é `conflicting key value violates exclusion constraint`. O `[` inclui o começo, e o `)` deixa o fim de fora. Na aplicação, trate esse erro e mostre "este horário acabou de ser reservado".

### Total ocupado e horários livres

Somar as durações contou 2h15 para uma sala que ficou ocupada por 2 horas, porque duas reservas se sobrepunham. O `range_agg` junta os períodos: das 10:00 às 12:00.

E os horários livres são uma subtração:

```sql
select tsmultirange(tsrange('2026-01-01 09:00', '2026-01-01 18:00'))
       - range_agg(tsrange(starts_at, ends_at)) as free
from bookings
where room = 1;
```

O resultado: 9:00 às 10:00, e 12:00 às 18:00.

## Trade-offs

- **O `exclude` precisa de um índice GiST,** que deixa cada insert um pouco mais lento.
- **Um fim vazio significa "sem fim".** Em um range, use `null` do lado direito. Com duas colunas, lembre-se de tratar o `null`.
- **O PostgreSQL 18 tem `without overlaps`** em chaves primárias. O MySQL não tem nada parecido: lá, bloqueie a linha da sala com `select ... for update` antes de verificar.

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 8, "Date Arithmetic", recipe 8.7, p. 231-237; Chapter 9, "Date Manipulation", recipes 9.10, 9.13, p. 293-311] - doc
- [PostgreSQL Documentation: Range Types (daterange, && overlap operator, exclusion constraints)](https://www.postgresql.org/docs/current/rangetypes.html) - doc
- [PostgreSQL Documentation: Date/Time Functions and Operators (OVERLAPS predicate)](https://www.postgresql.org/docs/current/functions-datetime.html) - doc
- [PostgreSQL Documentation: Set Returning Functions (generate_series)](https://www.postgresql.org/docs/current/functions-srf.html) - doc
- [MySQL Reference Manual: Window Function Descriptions (LEAD, LAG)](https://dev.mysql.com/doc/refman/8.4/en/window-function-descriptions.html) - doc
- [Microsoft Learn: LEAD (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/lead-transact-sql) - doc
- [Microsoft Learn: GENERATE_SERIES (Transact-SQL, SQL Server 2022+)](https://learn.microsoft.com/en-us/sql/t-sql/functions/generate-series-transact-sql) - doc
