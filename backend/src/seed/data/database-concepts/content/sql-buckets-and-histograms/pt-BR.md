---
version: 1.1
updatedAt: 2026-12-24
title: "Agrupando Dados em Buckets e Histogramas de Texto"
summary: Como dividir linhas em grupos iguais ou em faixas de preço, e por que as faixas vazias somem do gráfico.
---
## Objective

"Divida os clientes em 4 grupos" e "quantos pedidos há em cada faixa de preço?" parecem a mesma pergunta, e não são. A primeira fixa a **quantidade** de linhas de cada grupo; a segunda fixa os **valores**. Esta lição mostra as duas, com os erros que mudam os números.

## Use Cases

- Separar os 25% dos clientes que mais compram.
- Desenhar um gráfico de quantos pedidos há por faixa de preço.
- Dividir um trabalho em partes iguais.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Grupos do mesmo tamanho: `ntile`

```sql
select name, ntile(4) over (order by total desc, id) as quarter
from customers;
```

14 linhas em 4 grupos deram 4, 4, 3 e 3: os primeiros recebem a linha extra.

**Valores iguais podem ser separados.** Com as notas 10, 9, 9 e 8 em dois grupos, um 9 ficou no grupo 1 e o outro, no grupo 2. Se isso define um prêmio ou um desconto, é injusto. Use uma regra por valor.

### Faixas de valores

A forma mais simples é `amount / 10 * 10`, com inteiros: 47 vira 40. Há um erro à espera: `-1 / 10` é **0**, e o negativo foi para a faixa de 0 a 9, junto com o 3. `floor(amount / 10.0) * 10` o coloca em -10, que é o certo.

### As faixas vazias somem

Com `group by`, uma faixa sem pedidos não aparece, e o gráfico mente: 10 e 40 parecem vizinhos. Crie as faixas primeiro e junte os dados:

```sql
select b.i * 10 as bucket,
       count(p.amount) as orders,
       repeat('#', count(p.amount)::int) as chart
from generate_series(0, 5) as b(i)
left join payments p on p.amount >= b.i * 10 and p.amount < b.i * 10 + 10
group by b.i
order by b.i;
```

| bucket | orders | chart |
|---|---|---|
| 0 | 1 | # |
| 10 | 3 | ### |
| 20 | 0 | |
| 30 | 0 | |
| 40 | 1 | # |
| 50 | 1 | # |

O `::int` é obrigatório: sem ele, o erro é `function repeat(unknown, bigint) does not exist`.

Essa forma deixa de fora o que está antes de 0 e depois de 59. Nos meus dados, o -1 e o 120 ficaram fora. Compare sempre a soma das faixas com o total de linhas.

### Faixas de tamanhos diferentes

```sql
select case width_bucket(amount, array[0, 20, 100])
         when 0 then 'negative'
         when 1 then '0 to 19'
         when 2 then '20 to 99'
         else '100 or more'
       end as price_range,
       count(*)
from payments
group by 1;
```

O `width_bucket` recebe o começo de cada faixa. O que está abaixo da primeira recebe 0.

### Para onde vai cada valor

Um valor exatamente no limite precisa ficar em uma faixa só. Use `>=` no começo e `<` no fim. Com `between 0 and 10` e `between 10 and 20`, o 10 conta duas vezes.

## Trade-offs

- **O `ntile` muda quando chega um cliente novo.** O grupo de uma pessoa pode mudar sem ela comprar nada.
- **Poucas faixas escondem detalhes, e muitas mostram ruído.** Comece com 10 a 20.
- **Para tempos de resposta, os percentis dizem mais** (veja `sql-median-mode-and-outliers`).

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 12, "Reporting and Reshaping", recipes 12.7, 12.8, 12.9, 12.10, p. 386-394] - doc
- [PostgreSQL Documentation: Window Functions (`ntile`)](https://www.postgresql.org/docs/current/functions-window.html) - doc
- [PostgreSQL Documentation: String Functions (`repeat`, `lpad`)](https://www.postgresql.org/docs/current/functions-string.html) - doc
- [MySQL Reference Manual: Window Function Descriptions (`NTILE`)](https://dev.mysql.com/doc/refman/8.4/en/window-function-descriptions.html) - doc
- [MySQL Reference Manual: String Functions (`REPEAT`, `LPAD`)](https://dev.mysql.com/doc/refman/8.4/en/string-functions.html) - doc
- [SQL Server Documentation: NTILE (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/ntile-transact-sql) - doc
- [SQL Server Documentation: REPLICATE (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/replicate-transact-sql) - doc
