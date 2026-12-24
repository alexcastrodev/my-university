---
version: 1.1
updatedAt: 2026-12-24
title: "Apagando Registros Referenciados de Outra Tabela"
summary: Como apagar linhas com base em outra tabela sem apagar tudo por engano, o que acontece com os filhos e por que um delete é lento.
---
## Objective

Apagar linhas com base em outra tabela é onde um erro pequeno custa mais caro. Em um dos meus testes, um nome de coluna errado **apagou a tabela inteira**, sem um erro. Esta lição mostra como apagar com segurança, o que as chaves estrangeiras fazem e por que um `delete` pode ser lento.

## Use Cases

- Apagar os clientes que estão em uma lista.
- Apagar um registro que tem filhos em outras tabelas.
- Descobrir por que apagar 500 linhas leva segundos.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### O erro que apaga tudo

```sql
-- blocked tem a coluna customer_id, e NÃO a coluna id
delete from customers
where id in (select id from blocked);
```

Deveria ser um erro, mas não é. Como `blocked` não tem `id`, o banco usa o `id` de `customers`, que está do lado de fora. A condição vira "o id é igual a ele mesmo". As minhas 3 linhas foram apagadas.

Escreva sempre o nome da tabela, e o erro aparece:

```sql
delete from customers c
where exists (select 1 from blocked b where b.customer_id = c.id);
```

### Faça dentro de uma transação

```sql
begin;
delete from customers c where ... returning c.id, c.name;
-- eram as que você esperava, e na quantidade esperada?
rollback;   -- ou commit
```

### Apague o que não tem par

Com `not in`, um `NULL` na lista faz o comando **não apagar nada**. Com `not exists`, ele apagou as 2 linhas certas. Use `not exists` (veja `sql-anti-joins-and-optional-joins`).

### O que acontece com os filhos

| Chave estrangeira | Quando você apaga o pai |
|---|---|
| nada escrito | erro, se houver filhos |
| `on delete cascade` | os filhos também são apagados |
| `on delete set null` | os filhos ficam, sem pai |

O erro é o padrão mais seguro. Use `cascade` só quando o filho não faz sentido sozinho, como os itens de um pedido. Nunca para clientes e faturas.

### Um `delete` lento

Para cada linha apagada, o banco procura filhos nas outras tabelas. E o PostgreSQL **não cria** sozinho um índice na chave estrangeira. Apagando 500 clientes, com 200.000 pedidos:

| Índice em `orders.customer_id` | Tempo |
|---|---|
| não | 2,2 s |
| sim | 2 ms |

```sql
create index concurrently on orders (customer_id);
```

### Muitas linhas

Apague em blocos, com um `commit` para cada um:

```sql
delete from events
where id in (select id from events where created_at < date '2025-01-01' limit 10000);
```

Para apagar por mês, sempre, divida a tabela em partições: remover uma partição inteira é imediato.

## Trade-offs

- **O `delete` não devolve o espaço ao disco na hora.** O `vacuum` o deixa livre para linhas novas.
- **O `truncate` é imediato,** mas apaga tudo, e não aceita `where`.
- **Marcar como apagado (`deleted_at`) permite desfazer,** mas todas as consultas precisam se lembrar do filtro.

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 4, "Inserting, Updating, and Deleting", recipe 4.17, p. 87-89] - doc
- [PostgreSQL Documentation: DELETE (USING clause, self-join warning, standard compatibility)](https://www.postgresql.org/docs/current/sql-delete.html) - doc
- [PostgreSQL Documentation: Subquery Expressions (IN / NOT IN null semantics)](https://www.postgresql.org/docs/current/functions-subquery.html) - doc
- [MySQL Reference Manual: DELETE Statement (multiple-table syntax, ORDER BY/LIMIT restriction)](https://dev.mysql.com/doc/refman/8.4/en/delete.html) - doc
- [Microsoft Learn: DELETE (Transact-SQL) (FROM table_source extension vs. ISO subquery)](https://learn.microsoft.com/en-us/sql/t-sql/statements/delete-transact-sql) - doc
