---
version: 1.1
updatedAt: 2026-12-24
title: "Fazendo Joins ao Usar Agregações: Evitando o Fan-Out"
summary: Por que um total sai grande demais quando você junta pedidos e itens, por que o DISTINCT não resolve e como somar antes de juntar.
---
## Objective

Um pedido tem vários itens. Se você junta as duas tabelas e soma o frete, ele é contado **uma vez por item**, e o total sai grande demais. Não há um erro. Esta lição mostra o problema, uma solução popular que também está errada e a correta.

## Use Cases

- Descobrir por que o total de um relatório é maior que o do banco.
- Somar valores do pedido e dos itens na mesma consulta.
- Revisar uma consulta com vários `join` e um `sum`.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### O erro

A Ana tem dois pedidos, cada um com frete de 10. O primeiro tem dois itens, e o segundo, um. O frete certo é **20**.

```sql
select o.customer, sum(o.shipping), sum(i.price)
from orders o
join items i on i.order_id = o.id
group by o.customer;
```

| Forma | Frete da Ana |
|---|---|
| a consulta acima | **30** |
| com `sum(distinct o.shipping)` | **10** |
| somando antes de juntar | 20 |

No `join`, o pedido 1 aparece em duas linhas, e o frete de 10 dele é somado duas vezes.

### O `distinct` não resolve

O `sum(distinct ...)` remove **valores** iguais, não pedidos iguais. Os dois pedidos têm frete de 10, e ele contou um só. Em um teste em que os valores são todos diferentes, o resultado estaria certo, e o erro iria para a produção.

### Com duas tabelas, piora

O pedido 1 tem dois itens e dois pagamentos. No `join`, são 2 × 2 = 4 linhas. A Ana deveria ter 180 em itens e 200 pagos:

| | Itens | Pago |
|---|---|---|
| juntando tudo | **330** | **360** |
| somando antes | 180 | 200 |

### A solução: some primeiro, junte depois

```sql
select o.customer,
       sum(o.shipping) as shipping,
       sum(i.total)    as items,
       sum(p.total)    as paid
from orders o
left join (select order_id, sum(price)  as total from items    group by order_id) i on i.order_id = o.id
left join (select order_id, sum(amount) as total from payments group by order_id) p on p.order_id = o.id
group by o.customer;
```

Cada subconsulta devolve **uma linha por pedido**. O `join` não multiplica mais nada.

Para só contar pedidos, `count(distinct o.id)` é correto, porque o `id` nunca se repete: ele deu 2, e o `count(*)` deu 3.

### Como perceber

Antes de cada `sum`, pergunte: "neste resultado, uma linha desta tabela pode aparecer mais de uma vez?" Para conferir, compare o total com uma consulta de uma tabela só:

```sql
select sum(shipping) from orders;
```

## Trade-offs

- **A subconsulta soma a tabela inteira.** Se você filtra por um cliente, o `left join lateral` calcula só o necessário.
- **Não acrescente `distinct` até "dar certo".** Ele esconde o problema, e o banco trabalha mais.
- **Em um ORM, isso também acontece** quando você carrega duas listas com `join fetch`.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 3, "Working with Multiple Tables", receita 3.9, p. 52-56: doc
- [PostgreSQL Documentation: Window Functions](https://www.postgresql.org/docs/current/tutorial-window.html): doc
- [MySQL Reference Manual: Window Function Concepts and Syntax](https://dev.mysql.com/doc/refman/8.4/en/window-functions-usage.html): doc
- [Microsoft Learn: OVER Clause (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-over-clause-transact-sql): doc
