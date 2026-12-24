---
version: 1.1
updatedAt: 2026-12-24
title: "Anti-Joins e Joins Opcionais: Encontrando Linhas Faltantes e Adicionando Dados Sem Perder Linhas"
summary: Como achar quem não tem pedidos, por que o NOT IN pode não devolver nada e levar 20 segundos e quando um LEFT JOIN perde linhas.
---
## Objective

Duas perguntas comuns: "quais clientes **nunca** compraram?" e "mostre todos os clientes, com os pedidos **se houver**". As duas têm uma armadilha que devolve um resultado errado sem um erro. Esta lição mostra as duas e uma consulta que passou de 0,3 para mais de 20 segundos.

## Use Cases

- Achar clientes sem pedidos ou produtos sem vendas.
- Acrescentar dados opcionais a um relatório sem perder linhas.
- Corrigir um `NOT IN` que não devolve nada.

## Deep Dive

Rodei tudo com PostgreSQL 17: 1 milhão de clientes e 2 milhões de pedidos.

### Quem nunca comprou

```sql
select *
from customers c
where not exists (select 1 from orders o where o.customer_id = c.id);
```

| Forma | Tempo |
|---|---|
| `not exists` | 313 ms |
| `left join ... where o.id is null` | 320 ms |
| `not in (select customer_id from orders)` | **mais de 20 s**, eu cancelei |

As duas primeiras têm um tempo quase igual. Prefira o `not exists`: ele diz o que você quer.

### O `NOT IN` tem outro problema: o `NULL`

```sql
select n from (values ('Porto'), ('Faro')) c(n)
where n not in (select city from customers);
-- nenhuma linha
```

Faro não está na tabela e deveria aparecer. Mas um cliente tem a cidade `NULL`, e "Faro é diferente de não sei" não é verdadeiro. **Um** `NULL` na lista esvazia o resultado inteiro.

É também o motivo da lentidão: por causa dessa regra, o banco não pode usar o plano rápido. Com uma lista escrita à mão, como `not in (1, 2, 3)`, não há problema.

### O `LEFT JOIN` que perde linhas

Quero todos os clientes, com os pedidos pagos se houver:

```sql
select name, total from customers
left join orders on customer_id = customers.id
where status = 'paid';
-- Ana 10

select name, total from customers
left join orders on customer_id = customers.id and status = 'paid';
-- Ana 10, Bia NULL, Caio NULL
```

Na primeira, o `where` rodou **depois** da junção e removeu a Bia e o Caio, porque o `status` deles não é `'paid'`. O `left join` virou um `join` comum.

A regra: uma condição sobre a tabela opcional vai no `on`. Uma condição sobre a tabela principal vai no `where`.

### Conte sem contar o vazio

```sql
select name, count(*), count(o.customer_id)
from customers left join orders o on o.customer_id = customers.id
group by name;
-- Caio | 1 | 0
```

O Caio não tem pedidos, mas o `count(*)` contou a linha dele. Conte uma coluna da tabela opcional.

### Quem já comprou

Para "tem pelo menos um", use `exists`, e não `join`. Com `join`, um cliente com três pedidos aparece três vezes, e um `distinct` só esconde isso.

## Trade-offs

- **O `exists` para na primeira linha encontrada.** Com um índice na chave estrangeira, é rápido.
- **O PostgreSQL não cria sozinho um índice na chave estrangeira.** Crie: ele ajuda aqui e na hora de apagar.
- **Vários `left join` com "muitos" de cada lado multiplicam as linhas** (veja `sql-joins-with-aggregates-avoiding-fanout`).

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 3, "Working with Multiple Tables", recipes 3.5-3.6, p. 40-43] - doc
- [MySQL Reference Manual: Outer Join Optimization](https://dev.mysql.com/doc/refman/8.4/en/outer-join-optimization.html) - doc
- [PostgreSQL Documentation: Explicit Joins (LEFT/RIGHT/FULL JOIN)](https://www.postgresql.org/docs/current/queries-table-expressions.html) - doc
- [SQL Server Documentation: Subqueries (scalar subqueries in the SELECT list)](https://learn.microsoft.com/en-us/sql/relational-databases/performance/subqueries) - doc
