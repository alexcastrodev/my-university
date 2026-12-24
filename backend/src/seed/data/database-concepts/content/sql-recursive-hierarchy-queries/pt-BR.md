---
version: 1.1
updatedAt: 2026-12-24
title: Consultas Hierárquicas Recursivas e Travessia de Árvores
summary: Como ler uma árvore de qualquer profundidade com WITH RECURSIVE e como se proteger de uma consulta que nunca termina.
---
## Objective

"Todo mundo que está abaixo da Ana, em qualquer nível." Você não sabe quantos `join` escrever. Uma consulta recursiva repete o mesmo passo até não haver mais ninguém. Esta lição mostra como ler a árvore para baixo e para cima e como evitar uma consulta que nunca termina.

## Use Cases

- Listar uma equipe inteira, com os gerentes dos gerentes.
- Mostrar o caminho "Início > Livros > Romances".
- Somar as vendas de uma categoria com todas as subcategorias.

## Deep Dive

Rodei tudo com PostgreSQL 17. A Ana lidera a Bia e o Caio, a Bia lidera a Duda, e a Duda lidera o Edu.

### Para baixo

```sql
with recursive tree as (
  select id, name, 1 as level, name::text as path
  from employees
  where manager_id is null              -- 1. por onde começar

  union all

  select e.id, e.name, t.level + 1, t.path || ' > ' || e.name
  from employees e
  join tree t on e.manager_id = t.id    -- 2. como achar os próximos
)
select level, path from tree order by path;
```

| level | path |
|---|---|
| 1 | Ana |
| 2 | Ana > Bia |
| 3 | Ana > Bia > Duda |
| 4 | Ana > Bia > Duda > Edu |
| 2 | Ana > Caio |

A primeira parte roda uma vez. A segunda roda várias, sempre com as linhas que o passo anterior achou, e para quando não aparece nenhuma. O `order by path` coloca cada pessoa embaixo do gerente dela. O `level` ajuda a recuar o texto na tela.

### Para cima

Para descobrir o caminho do Edu até o topo, comece por ele e inverta o `join`:

```sql
with recursive up as (
  select id, name, manager_id from employees where name = 'Edu'
  union all
  select e.id, e.name, e.manager_id
  from employees e
  join up on e.id = up.manager_id
)
select name from up;          -- Edu, Duda, Bia, Ana
```

### Total de cada um, com todos abaixo

```sql
with recursive below as (
  select id as root, id from employees
  union all
  select b.root, e.id from employees e join below b on e.manager_id = b.id
)
select root, count(*) - 1 as people from below group by root;
-- Ana 4, Bia 2, Duda 1, Caio 0, Edu 0
```

### A consulta que nunca termina

Coloquei o Edu como gerente da Ana, por engano. A consulta começou a andar em círculos, e só parou porque eu tinha um limite de 3 segundos. Sem ele, ela continuaria, gastando memória e disco. A proteção, desde o PostgreSQL 14:

```sql
with recursive tree as (
  select id, name from employees where id = 1
  union all
  select e.id, e.name from employees e join tree t on e.manager_id = t.id
) cycle id set is_cycle using visited
select name, is_cycle from tree;
```

Ela para quando acha um `id` repetido e marca a linha. Se você só precisa do `id`, trocar `union all` por `union` também para, porque as linhas repetidas são descartadas. Com `level` ou `path` na consulta, isso não funciona: cada volta cria uma linha diferente.

Impeça na origem: antes de trocar um gerente, suba a partir do novo gerente e recuse se achar a própria pessoa.

### O índice

Em uma árvore de 200.000 pessoas, um ramo com 11.111:

| Índice em `manager_id` | Tempo |
|---|---|
| não | 39 ms |
| sim | 4,5 ms |

## Trade-offs

- **Para uma árvore muito lida e pouco alterada,** salve o caminho em uma coluna, com a extensão `ltree`.
- **Coloque um limite em produção:** um `statement_timeout`, ou `where t.level < 50` na segunda parte.
- **Não faça isso na aplicação, com uma consulta por nível.** Cada uma passa pela rede.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 13, "Hierarchical Queries", receitas 13.3, 13.4, 13.5, p. 444-458: doc
- [PostgreSQL Documentation: WITH Queries (Common Table Expressions), including SEARCH and CYCLE](https://www.postgresql.org/docs/current/queries-with.html): doc
- [MySQL Reference Manual: WITH (Common Table Expressions) and cte_max_recursion_depth](https://dev.mysql.com/doc/refman/8.4/en/with.html): doc
- [Microsoft Learn: WITH common_table_expression (Transact-SQL), recursive CTE guidelines and MAXRECURSION](https://learn.microsoft.com/en-us/sql/t-sql/queries/with-common-table-expression-transact-sql): doc
