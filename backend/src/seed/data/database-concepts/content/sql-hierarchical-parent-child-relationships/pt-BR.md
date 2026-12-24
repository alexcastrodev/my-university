---
version: 1.1
updatedAt: 2026-12-24
title: Relações Hierárquicas Pai-Filho com Self-Joins
summary: Funcionários e gerentes na mesma tabela: como ler um ou dois níveis sem perder quem está no topo.
---
## Objective

Um funcionário tem um gerente, que também é um funcionário. Uma categoria fica dentro de outra categoria. A mesma tabela aponta para ela mesma. Esta lição mostra como criar essa relação, como ler um ou dois níveis e quais erros fazem o diretor sumir do relatório.

## Use Cases

- Mostrar cada funcionário com o nome do gerente.
- Listar categorias e subcategorias em um menu.
- Descobrir quem não lidera ninguém.

## Deep Dive

Rodei tudo com PostgreSQL 17. A Ana lidera a Bia e o Caio, a Bia lidera a Duda, e a Duda lidera o Edu.

### A tabela

```sql
create table employees (
  id         int primary key,
  name       text not null,
  manager_id int references employees (id),
  check (manager_id <> id)
);

create index on employees (manager_id);
```

Quem está no topo tem o `manager_id` vazio. O `check` impede que uma pessoa seja a própria gerente. O índice deixa rápida a pergunta "quem são os liderados de X?", e o PostgreSQL não o cria sozinho.

### Um nível

```sql
select e.name, m.name as manager
from employees e
left join employees m on m.id = e.manager_id;
```

A tabela aparece duas vezes, com dois nomes. Com um `join` simples, **a Ana some**, porque não tem gerente.

### Dois níveis

```sql
select e.name, m.name as manager, d.name as manager_of_manager
from employees e
left join employees m on m.id = e.manager_id
left join employees d on d.id = m.manager_id;
```

Cada nível pede mais um `join`. Para um menu com exatamente dois níveis, isso é ótimo. Se a profundidade varia, use recursão (veja `sql-recursive-hierarchy-queries`).

### Quem não lidera ninguém?

| Consulta | Resultado |
|---|---|
| `where id not in (select manager_id from employees)` | **ninguém** |
| `where not exists (...)` | Caio e Edu |

A primeira falha por causa do `manager_id` vazio da Ana. Um único `null` na lista faz o `not in` não devolver nada. A certa:

```sql
select e.name
from employees e
where not exists (select 1 from employees x where x.manager_id = e.id);
```

### Quantas pessoas cada um lidera diretamente?

```sql
select m.name, count(e.id) as people
from employees m
left join employees e on e.manager_id = m.id
group by m.id, m.name;
```

`count(e.id)`, e não `count(*)`, para o Caio dar 0. Agrupe pelo `id`: duas pessoas podem ter o mesmo nome.

### Apagar alguém do meio

Com a chave estrangeira simples, apagar a Bia dá erro, porque a Duda aponta para ela. Decida antes: mover as pessoas para o gerente de cima, ou deixá-las sem gerente (`on delete set null`). Evite `on delete cascade` aqui: apagar a Ana apagaria a empresa inteira.

## Trade-offs

- **A tabela só guarda o presente.** Para "quem era o gerente em março?", você precisa de uma tabela com períodos.
- **Uma pessoa com dois gerentes não cabe.** Nesse caso, a relação vira uma tabela separada.
- **O `check` não impede ciclos maiores,** como a Ana ser liderada pelo Edu.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 13, "Hierarchical Queries", receitas 13.1, 13.2, p. 436-444: doc
- [PostgreSQL Documentation: Joins Between Tables (self-join with table aliases)](https://www.postgresql.org/docs/current/tutorial-join.html): doc
- [MySQL Reference Manual: JOIN Clause](https://dev.mysql.com/doc/refman/8.4/en/join.html): doc
