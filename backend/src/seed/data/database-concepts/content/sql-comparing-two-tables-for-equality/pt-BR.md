---
version: 1.1
updatedAt: 2026-12-24
title: "Comparando Duas Tabelas por Igualdade (Cardinalidade e Valores)"
summary: Uma consulta que acha todas as diferenças entre duas tabelas, incluindo linhas repetidas, quando a contagem diz que são iguais.
---
## Objective

Você migrou uma tabela, ou reescreveu um relatório. O resultado é o mesmo? Contar as linhas não basta: fiz uma cópia com 4 diferenças e a **mesma** contagem. Esta lição mostra uma consulta que acha todas.

## Use Cases

- Verificar uma cópia ou uma migração.
- Provar que uma consulta reescrita dá o mesmo resultado.
- Achar quais linhas mudaram entre duas datas.

## Deep Dive

Rodei tudo com PostgreSQL 17, com 500.000 linhas de cada lado.

### A contagem engana

Na cópia, mudei um valor, apaguei uma linha e repeti outra. As contagens: 500.000 e 500.000.

### Compare as duas direções

```sql
(select 'only in a' as origin, * from (select * from a except all select * from b) x)
union all
(select 'only in b', * from (select * from b except all select * from a) y)
order by id;
```

```
  origin   | id |    v
-----------+----+---------
 only in b |  5 | x5
 only in a |  9 | x9
 only in a | 77 | x77
 only in b | 77 | changed
```

Levou 0,56 s. Como ler: o 9 falta na cópia, o 5 está lá uma vez a mais, e o 77 tem valores diferentes. **Nenhuma linha** significa que elas são iguais.

### `except all`, e não `except`

Sem o `all`, o `except` ignora repetições. A mesma comparação achou só 3 diferenças: a linha 5 repetida sumiu do resultado.

E compare nas duas direções. Só `a except all b` não mostra o que sobra em `b`.

### Veja as colunas lado a lado

Quando há uma chave, o `full join` é mais fácil de ler:

```sql
select id, a.v as before, b.v as after
from a full join b using (id)
where a.v is distinct from b.v;
```

O `is distinct from` é importante: com `<>`, uma linha que existe de um lado só dá `NULL` e some. Atenção: esta forma não mostrou a linha 5 repetida, porque os valores são iguais.

### Para provar que uma consulta não mudou

```sql
create temp table before as <consulta antiga>;
create temp table after  as <consulta nova>;
```

Depois compare as duas com `except all`. Faça isso com dados reais, e não só com dez linhas de teste.

### Quando as tabelas estão em bancos diferentes

Compare um resumo por faixa e olhe só as faixas que são diferentes:

```sql
select id / 10000 as range, count(*), md5(string_agg(a::text, ',' order by id))
from a
group by 1;
```

O texto precisa ser produzido da mesma forma dos dois lados. Uma data ou um decimal em outro formato muda tudo.

## Trade-offs

- **O `except` precisa das colunas na mesma ordem.** Escreva os nomes; não confie no `*` em tabelas com histórias diferentes.
- **Deixe de fora as colunas que sempre mudam,** como `updated_at`.
- **Decimais calculados com `double` podem diferir no último dígito.** Arredonde antes de comparar.

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 3, "Working with Multiple Tables", recipe 3.7, p. 44-50] - doc
- [MySQL Reference Manual: Set Operations with UNION, INTERSECT, and EXCEPT](https://dev.mysql.com/doc/refman/8.0/en/set-operations.html) - doc
- [Microsoft Learn: EXCEPT and INTERSECT (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/language-elements/set-operators-except-and-intersect-transact-sql) - doc
- [PostgreSQL Documentation: 7.4. Combining Queries (UNION, INTERSECT, EXCEPT)](https://www.postgresql.org/docs/current/queries-union.html) - doc
- [Oracle Database SQL Language Reference: The UNION [ALL], INTERSECT, MINUS Operators](https://docs.oracle.com/en/database/oracle/oracle-database/26/sqlrf/The-UNION-ALL-INTERSECT-MINUS-Operators.html) - doc
