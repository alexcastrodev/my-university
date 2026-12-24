---
version: 1.1
updatedAt: 2026-12-24
title: "Subtotais e Totais Gerais: ROLLUP, CUBE e GROUPING SETS"
summary: Subtotais e um total geral em uma consulta só com o ROLLUP, sem confundir um subtotal com uma venda sem loja.
---
## Objective

Um relatório com as vendas de cada loja, o subtotal de cada região e o total geral pode sair de uma consulta só, com o `rollup`. Esta lição mostra como usá-lo e como não confundir um subtotal com uma venda sem loja.

## Use Cases

- Criar um relatório com subtotais e um total geral.
- Trocar três consultas juntadas com `union all`.
- Calcular totais por região e por loja na mesma leitura.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### A forma básica

`group by rollup (region, store)` cria três níveis: região com loja, só região, e tudo. As linhas de total vêm com `NULL` nas colunas que foram juntadas:

| region | store | sum |
|---|---|---|
| Norte | A | 10 |
| Norte | B | 20 |
| Norte | `NULL` | 30 |
| Sul | C | 30 |
| Sul | `NULL` | **5** |
| Sul | `NULL` | **35** |
| `NULL` | `NULL` | 65 |

Olhe as duas linhas do Sul com `NULL`. Uma é uma venda sem loja cadastrada, e a outra é o subtotal. Elas parecem iguais.

### O `grouping()` diz qual é o total

Ele devolve 1 quando a coluna foi juntada, e 0 quando o `NULL` veio dos dados. O relatório completo:

```sql
select case when grouping(region) = 1 then 'TOTAL' else region end as region,
       case when grouping(region) = 1 then ''
            when grouping(store) = 1  then 'subtotal'
            else coalesce(store, 'sem loja')
       end as store,
       sum(amount) as amount
from sales
group by rollup (region, store)
order by grouping(region), sales.region, grouping(store), sales.store;
```

Ele deu "Sul, sem loja, 5" e "Sul, subtotal, 35". Com `coalesce(store, 'subtotal')`, que é a forma comum, as duas linhas teriam o mesmo nome.

O `grouping` no `order by` coloca cada subtotal embaixo das linhas dele, e o total no fim.

### Quais níveis calcular

| Comando | Níveis para região e loja |
|---|---|
| `rollup (region, store)` | os dois, região, total |
| `cube (region, store)` | os dois, região, loja, total |
| `grouping sets ((region), (store), ())` | só os que você lista |

Use `rollup` quando uma coluna está dentro da outra: ano e mês, país e cidade. A ordem importa. Use `grouping sets` quando quer um controle preciso.

### E o tempo?

Em 1 milhão de linhas, com duas colunas: o `rollup` levou 108 ms, e três consultas com `union all`, 126 ms. Neste teste, o ganho de tempo foi pequeno. O ganho maior é ter uma consulta só: um filtro esquecido em uma das três partes faz o total não bater.

## Trade-offs

- **Não some a coluna depois.** Os subtotais estão no resultado, e a soma conta tudo mais de uma vez.
- **`count(distinct ...)` e médias saem certos em cada nível,** porque o banco os recalcula. Somar os parciais não daria certo.
- **Se a tela já soma os valores,** um `group by` simples basta.
- **O MySQL usa `group by region, store with rollup`** e não tem `cube` nem `grouping sets`.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 12, "Reporting and Reshaping", receitas 12.12, 12.13, 12.14, p. 397-412: doc
- [PostgreSQL Documentation: GROUPING SETS, CUBE, and ROLLUP](https://www.postgresql.org/docs/current/queries-table-expressions.html#QUERIES-GROUPING-SETS): doc
- [MySQL Reference Manual: GROUP BY Modifiers (WITH ROLLUP, GROUPING())](https://dev.mysql.com/doc/refman/8.4/en/group-by-modifiers.html): doc
- [MySQL HeatWave User Guide: GROUP BY Modifiers (CUBE and GROUPING SETS, HeatWave only)](https://dev.mysql.com/doc/heatwave/en/mys-hw-group-by-modifiers.html): doc
- [Microsoft Learn: GROUP BY (Transact-SQL): ROLLUP, CUBE, GROUPING SETS](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-group-by-transact-sql): doc
