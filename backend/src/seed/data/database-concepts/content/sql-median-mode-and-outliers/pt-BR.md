---
version: 1.1
updatedAt: 2026-12-24
title: Moda, Mediana e Detecção de Outliers com MAD
summary: Mediana, percentis e valores estranhos em SQL, por que a média engana e por que não se pode tirar a média de medianas.
---
## Objective

Um salário muito alto faz a média dizer algo que não é verdade para ninguém. Esta lição mostra a mediana, os percentis (p95, p99) e como achar valores estranhos, com os cuidados que cada um pede.

## Use Cases

- Descrever um salário, um preço ou um tempo de resposta típico.
- Calcular o p95 de uma API.
- Achar valores que parecem um erro de digitação.

## Deep Dive

Rodei tudo com PostgreSQL 17. Os salários: 1000, 1100, 1200, 1200, 1300 e 50000.

### Média, mediana e moda

```sql
select round(avg(salary))                                      as average,   -- 9300
       percentile_cont(0.5) within group (order by salary)     as median,    -- 1200
       mode()               within group (order by salary)     as mode       -- 1200
from salaries;
```

- **Média:** 9300. Ninguém ganha nada perto disso.
- **Mediana:** o valor do meio. Ela nem percebeu o 50000.
- **Moda:** o que mais se repete. Se há um empate, o `mode()` escolhe um e não avisa. Para ver todos, use `group by` com `fetch first 1 row with ties`.

### `cont` e `disc`

Com uma quantidade par, não há um valor no meio. Para 10 e 20:

| Função | Resultado |
|---|---|
| `percentile_cont(0.5)` | 15: ela calcula entre os dois |
| `percentile_disc(0.5)` | 10: ela devolve um valor que existe |

Use `cont` para números em geral, e `disc` quando o valor precisa existir, como um tamanho de sapato.

### Percentis de tempo de resposta

```sql
select percentile_cont(array[0.5, 0.95, 0.99]) within group (order by duration_ms)
from requests;
```

p95 = 300 ms significa que 95% dos pedidos levaram até 300 ms, e 5% levaram mais. A média esconde esses 5%.

### Nunca calcule a média de medianas

| Conta, para os valores 1, 2, 3, 100, 101 | Resultado |
|---|---|
| mediana de tudo | **3** |
| média das medianas de dois grupos | **51,25** |

O mesmo vale para o p95: você não pode tirar a média do p95 de cada servidor, ou de cada hora. Volte aos valores originais.

### Ache valores estranhos

A regra dos "3 desvios padrão" não achou **nada** na minha lista. O 50000 é tão grande que aumenta o próprio desvio e se esconde. A regra dos quartis não tem esse problema:

```sql
select s.salary
from salaries s,
     (select percentile_cont(0.25) within group (order by salary) as q1,
             percentile_cont(0.75) within group (order by salary) as q3
      from salaries) q
where s.salary > q3 + 1.5 * (q3 - q1)
   or s.salary < q1 - 1.5 * (q3 - q1);
```

Ela devolveu só o 50000. O `q1` e o `q3` são os valores nas posições de 25% e 75%.

Não apague o que achou. Olhe primeiro: pode ser um erro, uma fraude ou o seu melhor cliente.

## Trade-offs

- **A mediana precisa ordenar todos os valores.** Em tabelas muito grandes, calcule por dia e salve as contagens necessárias.
- **O `percentile_cont` não funciona com `over`** no PostgreSQL. Calcule em uma subconsulta com `group by` e use `join`.
- **O MySQL não tem essas funções.** A alternativa é usar `row_number()` e pegar a linha do meio.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 7, "Working with Numbers", receitas 7.9, 7.10, 7.16, p. 182-187, 197-201: doc
- [PostgreSQL Documentation: Aggregate Functions (ordered-set aggregates: mode, percentile_cont, percentile_disc)](https://www.postgresql.org/docs/current/functions-aggregate.html): doc
- [Microsoft Learn: PERCENTILE_CONT (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/percentile-cont-transact-sql): doc
- [MySQL Reference Manual: Aggregate Functions (still no MEDIAN or PERCENTILE_CONT as of 9.x)](https://dev.mysql.com/doc/refman/8.4/en/aggregate-functions.html): doc
