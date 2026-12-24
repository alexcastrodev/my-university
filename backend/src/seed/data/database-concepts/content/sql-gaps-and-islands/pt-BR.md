---
version: 1.1
updatedAt: 2026-12-24
title: "Lacunas e Ilhas: Valores Consecutivos e Geração de Sequências"
summary: Como achar números que faltam, dias seguidos e visitas a um site em SQL, e o que quebra quando há valores repetidos.
---
## Objective

Quais números de fatura estão faltando? Quantos dias seguidos o usuário entrou? Quando cada visita ao site começou e terminou? São o mesmo problema: achar **sequências** e **buracos**. Esta lição mostra as duas técnicas que resolvem quase todos os casos.

## Use Cases

- Achar números que faltam em uma sequência.
- Contar dias seguidos de uso.
- Separar os cliques de uma pessoa em visitas.

## Deep Dive

Rodei tudo com PostgreSQL 17. Os números: 1, 2, 3, 5, 6, 7, 8, 12, 20, 21.

### Sequências: número menos posição

```sql
select min(n) as first, max(n) as last, count(*) as size
from (
  select n, n - row_number() over (order by n) as grp
  from invoices
) x
group by grp
order by first;
```

| n | posição | n - posição |
|---|---|---|
| 1, 2, 3 | 1, 2, 3 | 0 |
| 5, 6, 7, 8 | 4, 5, 6, 7 | 1 |
| 12 | 8 | 4 |

Enquanto os números são seguidos, as duas colunas aumentam juntas, e a diferença não muda. Quando há um buraco, ela muda. O resultado: 1 a 3, 5 a 8, 12 a 12, 20 a 21.

### Buracos: olhe o próximo

```sql
select n + 1 as missing_from, next - 1 as missing_to
from (select n, lead(n) over (order by n) as next from invoices) x
where next > n + 1;
```

Ela devolveu 4 a 4, 9 a 11 e 13 a 19.

### Números repetidos quebram a conta

Inseri mais um 6. A consulta passou a dizer "de 1 a 8" e "de 5 a 6", o que está errado, e sem um erro. Troque o `row_number()` por `dense_rank()`, que dá a mesma posição para valores iguais.

### Dias seguidos

Com datas, é a mesma conta:

```sql
select user_name, min(day), max(day), count(*) as days
from (
  select user_name, day,
         day - (row_number() over (partition by user_name order by day))::int as grp
  from logins
) x
group by user_name, grp;
```

A Ana: 30 de janeiro a 1 de fevereiro, **3 dias**, e 5 de fevereiro sozinho. A mudança de mês não atrapalha. Se a pessoa entra várias vezes por dia, remova antes as repetições, com `select distinct`.

### Visitas: marque onde começa uma nova

Aqui não há um "próximo" exato. A regra é: mais de 30 minutos sem um clique começa outra visita.

```sql
select user_name, session, min(at), max(at), count(*)
from (
  select *, sum(is_new) over (partition by user_name order by at) as session
  from (
    select *,
           case when at - lag(at) over (partition by user_name order by at) <= interval '30 minutes'
                then 0 else 1 end as is_new
    from events
  ) a
) b
group by user_name, session;
```

A parte de dentro marca 1 em cada começo, e o `sum` transforma isso em um número de visita. Essa segunda técnica serve para qualquer regra: mudança de status, de preço, de lugar.

### Um buraco nem sempre é algo apagado

As colunas `serial` e `identity` **pulam** números. No meu teste, um insert recusado por `on conflict` gastou o número 2, e as linhas ficaram 1 e 3. Se a lei exige faturas sem buracos, não use uma sequência: use uma tabela com o último número, atualizada na mesma transação.

## Trade-offs

- **Essas consultas leem e ordenam a tabela inteira.** Um índice em `(user_name, day)` ajuda.
- **A consulta dos buracos não vê o que falta antes do primeiro nem depois do último.** Para isso, compare com `generate_series`.
- **Para visitas em grandes volumes,** calcule uma vez por dia e salve.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 10, "Working with Ranges", receitas 10.1, 10.3, 10.5, p. 313-317, 323-333: doc
- [PostgreSQL Documentation: Set Returning Functions (generate_series)](https://www.postgresql.org/docs/current/functions-srf.html): doc
- [PostgreSQL Documentation: Window Function Calls (default RANGE frame, peer rows)](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-WINDOW-FUNCTIONS): doc
- [MySQL Reference Manual: WITH (Common Table Expressions, recursion and cte_max_recursion_depth)](https://dev.mysql.com/doc/refman/8.4/en/with.html): doc
- [MySQL Reference Manual: Out-of-Range and Overflow Handling (unsigned subtraction)](https://dev.mysql.com/doc/refman/8.4/en/out-of-range-and-overflow.html): doc
- [Microsoft Learn: GENERATE_SERIES (Transact-SQL, SQL Server 2022+)](https://learn.microsoft.com/en-us/sql/t-sql/functions/generate-series-transact-sql): doc
- [Microsoft Learn: OVER Clause (Transact-SQL, ROWS/RANGE default frame)](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-over-clause-transact-sql): doc
