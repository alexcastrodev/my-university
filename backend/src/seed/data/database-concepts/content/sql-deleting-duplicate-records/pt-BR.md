---
version: 1.1
updatedAt: 2026-12-24
title: "Apagando Registros Duplicados"
summary: Como apagar linhas repetidas escolhendo qual fica, uma forma mais de 50 vezes mais rápida que a comum e como impedir que voltem.
---
## Objective

Remover linhas repetidas tem três partes: decidir qual fica, apagar as outras e **impedir que voltem**. Esta lição faz as três e mostra que a forma mais conhecida não terminou em 20 segundos em uma tabela em que outra levou 0,35.

## Use Cases

- Limpar clientes cadastrados duas vezes.
- Preparar uma tabela para receber uma regra `unique`.
- Escolher qual das linhas repetidas manter.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Primeiro, olhe

```sql
select lower(email), count(*)
from customers
where email is not null
group by lower(email)
having count(*) > 1;
```

Decida o que significa "repetido". `a@x` e `A@x` são diferentes para o banco, e a mesma pessoa para você. E quem não tem e-mail não é repetido: sem o `where`, todos os vazios viram um grupo só, e um dos meus testes teria apagado um cliente por causa disso.

### Apague, escolhendo quem fica

```sql
begin;

with ranked as (
  select id,
         row_number() over (partition by lower(email) order by id desc) as position
  from customers
  where email is not null
)
delete from customers c
using ranked r
where c.id = r.id and r.position > 1
returning c.*;

-- olhe o que saiu, e só então: commit;
```

O `row_number()` numera cada grupo. O `order by` decide quem é o número 1, ou seja, quem fica: `id desc` mantém o mais novo. O `returning` mostra o que foi apagado, e a transação permite desfazer.

### A forma conhecida é lenta

Em 500.000 linhas com 250.000 repetições:

| Forma | Tempo |
|---|---|
| `where id not in (select min(id) ... group by email)` | **mais de 20 s**, eu cancelei |
| `delete ... using` | **0,35 s** |

```sql
delete from customers a
using customers b
where a.email = b.email and a.id > b.id;   -- mantém o menor id
```

### Antes de apagar, mova os filhos

Se o cliente repetido tem pedidos, eles precisam ir para o que fica. Faça um `update orders set customer_id = ...` na mesma transação. Com `on delete cascade`, os pedidos seriam **apagados** junto, sem aviso.

### Impeça que voltem

```sql
create unique index on customers (lower(email));
```

Sem isso, os duplicados voltam: a aplicação verifica e insere, e dois pedidos simultâneos passam. Enquanto há linhas repetidas, esse comando falha, o que é uma boa forma de provar que a limpeza terminou.

Em produção, use `create unique index concurrently`, para não bloquear a escrita.

### Uma tabela sem `id`

O PostgreSQL tem uma coluna escondida, `ctid`, com a posição da linha. Use-a no lugar do `id`, na mesma consulta. Funcionou no meu teste com linhas idênticas. Depois acrescente uma chave primária.

## Trade-offs

- **Faça uma cópia antes:** `create table customers_backup as select * from customers`.
- **Para milhões de linhas, apague em blocos,** para não segurar locks por muito tempo.
- **No MySQL, você não pode apagar de uma tabela e lê-la em uma subconsulta** no mesmo comando. Use `join`.

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 4, "Inserting, Updating, and Deleting", recipe 4.16, p. 85-87] - doc
- [PostgreSQL Documentation: DELETE (USING clause)](https://www.postgresql.org/docs/current/sql-delete.html) - doc
- [MySQL Reference Manual: DELETE Statement (same-table subquery restriction, WITH clause support)](https://dev.mysql.com/doc/refman/8.4/en/delete.html) - doc
- [MySQL Reference Manual: Window Function Restrictions](https://dev.mysql.com/doc/refman/8.4/en/window-function-restrictions.html) - doc
- [Microsoft Learn: WITH common_table_expression (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/queries/with-common-table-expression-transact-sql) - doc
