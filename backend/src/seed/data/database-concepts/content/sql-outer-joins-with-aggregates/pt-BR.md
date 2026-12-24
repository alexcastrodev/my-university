---
version: 1.1
updatedAt: 2026-12-24
title: Fazendo Outer Joins ao Usar Agregações
summary: Um relatório que inclui quem não comprou nada: os cuidados com count, sum, having e filtros quando há um LEFT JOIN.
---
## Objective

Um relatório de vendas por cliente costuma esconder quem **não** comprou nada. E, quando você os inclui, o `count`, o `avg` e o `having` dão respostas estranhas. Esta lição mostra os quatro cuidados ao somar com `left join`.

## Use Cases

- Mostrar todos os clientes, com zero para quem não comprou.
- Achar quem comprou menos que um certo valor.
- Calcular uma média correta quando há clientes sem vendas.

## Deep Dive

Rodei tudo com PostgreSQL 17. A Ana comprou 180, a Bia comprou 20, e o Caio tem um pedido sem itens.

### 1. O `join` tira quem não tem nada

Com `join`, o Caio sumiu do relatório. Com `left join`, ele aparece:

```sql
select o.customer,
       coalesce(sum(i.price), 0) as total,
       count(i.order_id)         as items
from orders o
left join items i on i.order_id = o.id
group by o.customer;
```

| Cliente | `sum(price)` | `coalesce(sum(price), 0)` |
|---|---|---|
| Ana | 180 | 180 |
| Bia | 20 | 20 |
| Caio | `NULL` | 0 |

O `coalesce` vai **por fora** do `sum`.

### 2. O `count(*)` conta a linha vazia

Para o Caio, o `count(*)` dá 1, e o `count(i.order_id)` dá 0. O `left join` cria uma linha para ele, com as colunas do item vazias. Conte uma coluna da tabela da direita.

### 3. O `having` esquece quem tem `NULL`

Quem comprou menos de 60?

```sql
select o.customer
from orders o left join items i on i.order_id = o.id
group by o.customer
having sum(i.price) < 60;                  -- só a Bia

-- com having coalesce(sum(i.price), 0) < 60: Bia e Caio
```

Faltou justamente o cliente que não comprou nada.

### 4. Um filtro no `where` desfaz o `left join`

Quero só os itens a partir de 50, sem perder clientes. No `where`, quem não tem nenhum some. Use o `filter`, que age só naquela soma:

```sql
select o.customer,
       coalesce(sum(i.price) filter (where i.price >= 50), 0) as large_items
from orders o left join items i on i.order_id = o.id
group by o.customer;
-- Ana 150, Bia 0, Caio 0
```

Com vários `filter`, você calcula pago, aberto e cancelado em uma leitura só.

### A média tem duas respostas

Para o Caio, `avg(price)` é `NULL`, e `avg(coalesce(price, 0))` é 0. "Média dos itens vendidos" e "média por cliente, incluindo zero" são perguntas diferentes. Escreva no relatório qual é.

## Trade-offs

- **A primeira tabela define quem aparece.** Comece pela que precisa estar completa: clientes, dias, produtos.
- **O `filter` não existe no MySQL nem no SQL Server.** Lá, use `sum(case when ... then price end)`.
- **Com dois `left join` de "muitos", os valores se multiplicam** (veja `sql-joins-with-aggregates-avoiding-fanout`).

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 3, "Working with Multiple Tables", receita 3.10, p. 57-59: doc
- [PostgreSQL Documentation: Window Functions](https://www.postgresql.org/docs/current/tutorial-window.html): doc
- [PostgreSQL mailing list: DISTINCT support inside window aggregate functions (WIP patch, still unmerged)](https://www.postgresql.org/message-id/CAN1Pwonf4waD+PWkEFK8ANLua8fPjZ4DmV+hixO62+LiR8gwaA@mail.gmail.com): doc
- [MySQL Reference Manual: Window Function Concepts and Syntax](https://dev.mysql.com/doc/refman/8.4/en/window-functions-usage.html): doc
