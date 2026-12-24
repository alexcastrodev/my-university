---
version: 1.1
updatedAt: 2026-12-24
title: "Identificando e Evitando Produtos Cartesianos"
summary: O que acontece quando falta a condição de um join, como perceber no plano antes de rodar e quando combinar tudo de propósito.
---
## Objective

Se você esquece a condição de um `join`, o banco combina **cada** linha de uma tabela com **cada** linha da outra. Não há um erro: o relatório só sai com dinheiro demais, ou nunca termina. Esta lição mostra como perceber isso antes de rodar e um caso em que essa combinação é útil.

## Use Cases

- Descobrir por que um total saiu três vezes maior.
- Entender uma consulta que nunca termina.
- Mostrar os dias sem vendas em um relatório.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### O erro

3 clientes e 2 pedidos, que somam 30:

```sql
select sum(total) from orders;                -- 30
select sum(total) from orders, customers;     -- 90
```

Faltou a condição. Cada pedido foi contado uma vez para **cada** cliente.

### Com tabelas grandes, não termina

Pedi só o plano, com 1 milhão de clientes e 2 milhões de pedidos:

```
Nested Loop  (cost=0.00..34766053611.00 rows=2000000000000 width=52)
```

2 trilhões de linhas. É assim que você percebe antes de rodar: use o `explain` e procure um `Nested Loop` **sem** condição e com um `rows` absurdo.

### Como evitar

1. **Escreva `join ... on`, nunca uma vírgula.** Com uma vírgula, esquecer a condição é válido. Com `join`, a falta do `on` é um erro de sintaxe:

```sql
select sum(o.total)
from orders o
join customers c on c.id = o.customer_id;
```

2. **Conte as condições:** para `n` tabelas, há pelo menos `n - 1`.
3. **Verifique a chave.** Um `join` por uma coluna que se repete dos dois lados, como a cidade, também multiplica, e aqui ninguém esqueceu o `on`.
4. **Desconfie do `distinct`.** Se você o colocou para "tirar duplicados", o problema provavelmente está no `join`.

### Quando é útil

O `cross join` faz a combinação de propósito. O uso mais comum é não perder os dias sem vendas:

```sql
select d::date as day, coalesce(sum(o.total), 0) as total
from generate_series(date '2026-01-01', date '2026-01-03', interval '1 day') d
left join orders o on o.day = d
group by d
order by d;
-- 01: 0    02: 10    03: 0
```

Com `cross join products`, você teria uma linha por dia **e** produto. Escreva `cross join`, e não uma vírgula: quem lê sabe que foi de propósito.

## Trade-offs

- **O `statement_timeout` protege o banco** de uma consulta assim. Defina um limite para o usuário da aplicação e para o dos relatórios.
- **Em testes com poucas linhas, o erro passa.** Com um cliente, o total está certo. Use pelo menos duas linhas em cada tabela.
- **Limite o tamanho de uma combinação intencional:** 365 dias × 10.000 produtos já são 3,6 milhões de linhas.

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 3, "Working with Multiple Tables", recipe 3.8, p. 51] - doc
- [PostgreSQL Documentation: 7.2.1. Joined Tables (CROSS JOIN vs. old-style comma FROM)](https://www.postgresql.org/docs/current/queries-table-expressions.html) - doc
- [MySQL Reference Manual: JOIN Clause](https://dev.mysql.com/doc/refman/8.0/en/join.html) - doc
- [Microsoft Learn: FROM (Transact-SQL), joined tables](https://learn.microsoft.com/en-us/sql/t-sql/queries/from-transact-sql) - doc
