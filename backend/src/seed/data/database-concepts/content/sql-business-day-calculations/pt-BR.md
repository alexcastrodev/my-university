---
version: 1.1
updatedAt: 2026-12-24
title: "Dias Úteis e Contagens de Dia da Semana em uma Faixa de Datas"
summary: Como contar e somar dias úteis com feriados, e por que uma tabela de calendário é melhor que uma fórmula.
---
## Objective

"Entrega em 3 dias úteis" depende de fins de semana e de feriados, e o banco não conhece os feriados. Esta lição mostra como contar dias úteis, como somá-los a uma data e por que uma tabela de calendário resolve melhor que uma fórmula.

## Use Cases

- Calcular um prazo em dias úteis.
- Contar quantos dias úteis há entre duas datas.
- Medir o tempo de atendimento sem os fins de semana.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Contar

Crie uma linha para cada dia e tire os que não contam:

```sql
select count(*)
from generate_series(date '2026-12-21', date '2027-01-03', interval '1 day') as g(day)
where extract(isodow from g.day) < 6
  and not exists (select 1 from holidays h where h.day = g.day);
```

De 21 de dezembro a 3 de janeiro há 14 dias, 10 de segunda a sexta, e **8** dias úteis, por causa de 25 de dezembro e 1 de janeiro.

O `isodow` vai de 1 (segunda) a 7 (domingo). Com `dow`, o domingo é **0**, e `dow < 6` contaria os domingos como dias úteis.

### Não subtraia os feriados no fim

A fórmula "dias de semana menos feriados" é tentadora. A minha tabela também tinha 27 de dezembro, que é um domingo. A conta daria 10 - 3 = 7, tirando um dia que já estava fora. A consulta acima não tem esse problema, porque olha cada dia uma vez só.

### Uma tabela de calendário

Para somar dias úteis, e para todos usarem a mesma regra, deixe a resposta pronta:

```sql
create table calendar (
  day         date primary key,
  is_business boolean not null,
  number      int              -- dias úteis acumulados até aqui
);

insert into calendar (day, is_business)
select g.day::date,
       extract(isodow from g.day) < 6
         and not exists (select 1 from holidays h where h.day = g.day)
from generate_series(date '2020-01-01', date '2030-12-31', interval '1 day') as g(day);

update calendar c set number = x.number
from (select day, sum(is_business::int) over (order by day) as number from calendar) x
where x.day = c.day;
```

Onze anos ocupam 4.018 linhas e 648 kB. Agora, "3 dias úteis depois de 24 de dezembro" é uma busca:

```sql
select min(day) from calendar
where is_business
  and number = (select number from calendar where day = date '2026-12-24') + 3;
-- 2026-12-30
```

O dia 25 é feriado, 26 e 27 são o fim de semana, e a contagem é 28, 29 e 30. Entre duas datas, subtraia os dois valores de `number`.

### Antes de escrever, decida

- O primeiro dia conta? Em "entre duas datas", diga se inclui o começo e o fim.
- E se o pedido chega na sexta às 19h? Muitos contratos consideram o próximo dia útil.
- Feriados de quem? Eles mudam por país, estado e cidade. Se preciso, inclua uma coluna `region` na chave.
- Em que fuso horário o dia termina?

## Trade-offs

- **A tabela acaba.** Em 2031, a busca não devolve nada, sem um erro. Crie um alerta para quando faltar menos de um ano.
- **Os feriados mudam por lei.** Ao atualizar um, recalcule o `number`.
- **Para prazos já prometidos, salve a data final** no pedido. Um feriado novo não pode mudar o que o cliente leu.

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 8, "Date Arithmetic", recipes 8.3, 8.6, p. 210-215, 220-231] - doc
- [PostgreSQL Documentation: Date/Time Functions and Operators (`extract`, `dow` vs `isodow`)](https://www.postgresql.org/docs/current/functions-datetime.html) - doc
- [PostgreSQL Documentation: Set Returning Functions (`generate_series`)](https://www.postgresql.org/docs/current/functions-srf.html) - doc
- [MySQL Reference Manual: Date and Time Functions (`WEEKDAY`, `DAYOFWEEK`, `DAYNAME`)](https://dev.mysql.com/doc/refman/8.4/en/date-and-time-functions.html) - doc
- [Microsoft Learn: SET DATEFIRST (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/statements/set-datefirst-transact-sql) - doc
- [Microsoft Learn: DATEPART (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/datepart-transact-sql) - doc
- [Microsoft Learn: GENERATE_SERIES (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/generate-series-transact-sql) - doc
