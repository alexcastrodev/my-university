---
version: 1.2
updatedAt: 2026-12-24
title: "SQL: Ranking e Navegação entre Linhas com Window Functions"
summary: "Duas pessoas com os mesmos pontos: quem fica em segundo? Três funções dão três respostas. E como comparar cada linha com a anterior, sem juntar a tabela com ela mesma."
---
## Objective

Ana tem 90 pontos, Bruno e Carla têm 85, e Davi tem 70. Em que lugar está o Davi: terceiro ou quarto? O SQL tem três funções para isso, e cada uma responde de um jeito.

Esta lição mostra como escolher, e outras duas que olham a linha vizinha: `lag` (a anterior) e `lead` (a próxima). Elas respondem "quanto mudou desde ontem?" sem juntar a tabela com ela mesma.

## Use Cases

- Rankings de vendas, jogos e provas.
- A diferença entre um dia e o anterior.
- O tempo entre dois pedidos do mesmo cliente.

## Deep Dive

Rodei tudo com PostgreSQL 18.

### Três respostas para um empate

```sql
select name, points,
       row_number() over w,
       rank()       over w,
       dense_rank() over w
from score
window w as (order by points desc);
```

| name | points | `row_number` | `rank` | `dense_rank` |
|---|---|---|---|---|
| Ana | 90 | 1 | 1 | 1 |
| Bruno | 85 | 2 | 2 | 2 |
| Carla | 85 | **3** | **2** | **2** |
| Davi | 70 | 4 | **4** | **3** |

- `row_number`: números sempre diferentes. No empate, a ordem é **qualquer uma**.
- `rank`: igual no empate, e depois **pula**. É como nas Olimpíadas: duas pratas, e nenhum bronze.
- `dense_rank`: igual no empate, e **não** pula. Responde "qual é o 3º maior valor?".

### Cuidado com `row_number` e empates

Bruno veio antes de Carla por acaso. Amanhã pode ser o contrário, com os mesmos dados. Se o resultado importa, ponha algo único no fim: `order by points desc, id`.

### Filtrando pelo lugar

Isto não funciona:

```sql
select name from score where rank() over (order by points desc) <= 3;
```

O PostgreSQL responde `window functions are not allowed in WHERE`. O `where` roda **antes** de o ranking existir. Ponha o ranking dentro, e filtre fora:

```sql
select * from (
    select name, points, rank() over (order by points desc) as place
    from score
) ranked
where place <= 3;
```

### A linha anterior e a próxima

```sql
select day, total,
       lag(total) over w         as before,
       total - lag(total) over w as change,
       lead(day) over w - day    as days_until_next
from sale
window w as (order by day);
```

| day | total | before | change | days_until_next |
|---|---|---|---|---|
| 01 | 100 | | | 1 |
| 02 | 130 | 100 | 30 | 1 |
| 03 | 90 | 130 | -40 | **2** |
| 05 | 120 | 90 | 30 | |

A primeira linha não tem anterior, então vem `null`. Para outro valor, use `lag(total, 1, 0)`. O 1 diz quantas linhas voltar.

E olhe o dia 03: a próxima linha é 2 dias depois. O `lag` vai para a **linha** anterior, e não para o **dia** anterior. Se falta um dia, você compara com outra data sem perceber.

### Um grupo de cada vez

O `partition by` recomeça a cada grupo. Aqui, cada pedido olha só o anterior do mesmo cliente:

```sql
select created,
       lag(created) over (partition by customer order by created, id) as before
from orders;
```

O jeito antigo pede o anterior com uma subconsulta para cada linha:

```sql
select created,
       (select p.created from orders p
        where p.customer = o.customer and (p.created, p.id) < (o.created, o.id)
        order by p.created desc, p.id desc limit 1) as before
from orders o;
```

Com cerca de 40 mil pedidos, o `lag` levou 13 ms e a subconsulta 31 ms, mesmo com um índice perfeito para ela. Sem o índice, a subconsulta leria muito mais.

### A armadilha do `last_value`

`last_value(total) over (order by day)` parece dar o último de todos. Ele dá a **linha atual**: 100, 130, 90, 120. Por padrão, a janela vai do começo só até onde você está.

Diga que quer tudo:

```sql
last_value(total) over (order by day
    rows between unbounded preceding and unbounded following)
```

Agora todas as linhas recebem 120. Ou use `first_value` com a ordem invertida, que não tem esse problema.

## Trade-offs

- **Ele precisa ordenar**: um índice em `(customer, created)` pode evitar esse trabalho.
- **Várias janelas na mesma consulta**: se têm a mesma ordem, declare uma vez com `window w as (...)`. É mais fácil de ler.
- **Para uma só linha por grupo**, há jeitos mais rápidos. Veja [paginação e extremos por grupo](sql-pagination-top-n-and-extremes-per-group).
- **Para dias seguidos sem buracos**, veja [gaps and islands](sql-gaps-and-islands).

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 11, "Advanced Searching", receitas 11.7, 11.8, 11.9, p. 345-351: doc
- [PostgreSQL Documentation: Window Functions (row_number, rank, dense_rank, lag, lead)](https://www.postgresql.org/docs/current/functions-window.html): doc
- [MySQL Reference Manual: Window Function Descriptions (LAG/LEAD offsets, RANK/DENSE_RANK/ROW_NUMBER)](https://dev.mysql.com/doc/refman/8.4/en/window-function-descriptions.html): doc
- [Microsoft Learn: ROW_NUMBER (Transact-SQL): ORDER BY obrigatório e não determinismo em empates](https://learn.microsoft.com/en-us/sql/t-sql/functions/row-number-transact-sql): doc
- [Microsoft Learn: OVER Clause (Transact-SQL): funções de ranking não aceitam ROWS ou RANGE](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-over-clause-transact-sql): doc
