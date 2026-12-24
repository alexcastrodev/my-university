---
version: 1.1
updatedAt: 2026-12-24
title: Despivotando Colunas em Linhas
summary: Como transformar as colunas de uma planilha em linhas, o que fazer com células vazias e como tirar a média entre colunas.
---
## Objective

Uma planilha chega com as colunas `jan`, `feb`, `mar`. Para somar, filtrar ou desenhar um gráfico, você quer uma **linha** por mês. Esta lição mostra como fazer isso em um comando, o que acontece com as células vazias e como calcular corretamente a média de várias colunas.

## Use Cases

- Importar uma planilha com uma coluna por mês.
- Calcular o maior valor ou a média entre colunas.
- Corrigir uma tabela com `phone1`, `phone2`, `phone3`.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### `lateral` com `values`

```sql
select b.id, m.month, m.amount
from budget b
cross join lateral (values
  (date '2026-01-01', b.jan),
  (date '2026-02-01', b.feb),
  (date '2026-03-01', b.mar)
) as m(month, amount)
where m.amount is not null;
```

Para cada linha da tabela, o `values` cria três. Aproveite para trocar o nome da coluna por uma data de verdade.

Decida o que significa uma célula vazia. Sem a última linha, ela vira uma linha com `null`. "Não vendeu" e "não informou" são diferentes: só a tire se ninguém precisa dessa informação.

### E o `union all`?

A forma mais antiga é um `select` por coluna, juntados com `union all`. Com 6 colunas e 1 milhão de linhas em memória:

| Forma | Tempo |
|---|---|
| `union all`, 6 leituras | 369 ms |
| `lateral`, 1 leitura | 447 ms |

Você vai achar textos que dizem que o `lateral` é sempre mais rápido, porque lê a tabela uma vez só. Neste teste, não foi. Ele tende a ganhar quando a leitura é cara: uma tabela em disco, ou uma consulta pesada no lugar da tabela. Escolha-o porque é curto, e porque o filtro é escrito uma vez só.

### Muitas colunas

Se a lista é longa, o JSON evita escrever cada uma:

```sql
select b.id, e.key as month, e.value
from budget b
cross join lateral jsonb_each_text(to_jsonb(b) - 'id') as e(key, value);
```

Uma coluna nova entra sozinha, o que pode ser bom ou ruim. Todos os valores viram texto.

### Calcule entre colunas

Com os valores 10, vazio e 30:

| Conta | Resultado |
|---|---|
| `jan + feb + mar` | **`NULL`** |
| `greatest(jan, feb, mar)` | 30 |
| média com `values` | 20 |

```sql
select id, (select avg(x) from (values (jan), (feb), (mar)) as t(x)) as average
from budget;
```

Uma soma com um valor vazio é vazia. As funções `avg` e `sum` pulam o `null`.

### Se a tabela é sua, mude-a

`phone1`, `phone2` e `phone3` são um sinal de que falta uma tabela. Para buscar, você precisa olhar três colunas, e o quarto telefone não cabe. Mova-os para `phones (customer_id, phone)`, com o mesmo comando acima dentro de um `insert`.

## Trade-offs

- **Todas as colunas precisam ter o mesmo tipo.** Se preciso, converta com `::text`.
- **O número de linhas é multiplicado pelo número de colunas.** Filtre antes.
- **O SQL Server tem `unpivot`,** que tira os vazios sem avisar. O `cross apply (values ...)` os mantém.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 12, "Reporting and Reshaping", receitas 12.3, 12.4, p. 377-382: doc
- [Microsoft Learn: Using PIVOT and UNPIVOT (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/queries/from-using-pivot-and-unpivot): doc
- [PostgreSQL Documentation: LATERAL Subqueries](https://www.postgresql.org/docs/current/queries-table-expressions.html#QUERIES-LATERAL): doc
- [MySQL Reference Manual: Lateral Derived Tables (8.0.14+)](https://dev.mysql.com/doc/refman/8.4/en/lateral-derived-tables.html): doc
