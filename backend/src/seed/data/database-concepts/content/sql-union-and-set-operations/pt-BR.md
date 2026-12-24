---
version: 1.1
updatedAt: 2026-12-24
title: "Empilhando Conjuntos de Linhas: UNION, UNION ALL e a Família Ampliada de Operadores de Conjunto"
summary: Por que o UNION fez dinheiro sumir de um relatório, quando usar UNION ALL e como funcionam o INTERSECT e o EXCEPT.
---
## Objective

O `UNION` junta as linhas de duas consultas. Mas ele também **remove linhas repetidas**, e isso pode fazer dinheiro sumir de um relatório. Esta lição mostra o erro, a diferença de tempo e como usar o `INTERSECT` e o `EXCEPT`.

## Use Cases

- Juntar pagamentos que estão em duas tabelas.
- Achar o que existe em uma lista e não na outra.
- Corrigir um total baixo demais.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### O total que encolheu

Pagamentos por Pix: Ana 50, Ana 50, Bia 30. Por cartão: Ana 50. O total certo é 180.

```sql
select sum(amount) from (select * from pix union     select * from card) p;   --  80
select sum(amount) from (select * from pix union all select * from card) p;   -- 180
```

Para o `UNION`, os três pagamentos de 50 da Ana são a mesma linha. Ele fica com uma. Repare que ele também removeu a repetição **dentro** da primeira tabela.

A regra: use `UNION ALL`. Use `UNION` só quando quiser remover repetições.

### E é mais lento

Com duas consultas de 1 milhão de linhas:

| | Tempo |
|---|---|
| `union` | 736 ms |
| `union all` | 58 ms |

Para remover repetições, o banco precisa comparar todas as linhas.

### As colunas são juntadas pela posição

As duas consultas precisam ter a mesma quantidade de colunas e tipos compatíveis. Os **nomes não importam**:

```sql
select name, city from customers
union all
select city, name from suppliers;   -- trocadas, e nenhum erro
```

Os nomes no resultado vêm da primeira consulta. O `ORDER BY` vai só no fim e vale para tudo. Para saber de onde veio cada linha, acrescente uma coluna fixa: `select 'pix' as origin, ...`.

### Nas duas, ou só em uma

| Operação | Devolve |
|---|---|
| `a intersect b` | o que está nas duas |
| `a except b` | o que está em `a` e não em `b` |

Elas também removem repetições. Com o exemplo dos pagamentos, `pix except card` dá 1 linha (Bia), e `pix except all card` dá 2: Bia e o segundo 50 da Ana.

Diferente do `<>` e do `=`, aqui dois `NULL` são considerados iguais. Isso é útil para comparar tabelas (veja `sql-comparing-two-tables-for-equality`).

### A ordem das operações

O `INTERSECT` é feito antes do `UNION`, como a multiplicação antes da soma. Use parênteses quando misturar.

### Em outros bancos

O `INTERSECT` e o `EXCEPT` existem no MySQL a partir da versão 8.0.31. No Oracle, o `EXCEPT` se chamava `MINUS`.

## Trade-offs

- **Se você junta a mesma tabela duas vezes, talvez um `or` ou um `in` baste,** com uma leitura só.
- **Mas o `union all` pode ajudar um `or` entre duas colunas,** quando cada uma tem o seu índice.
- **Filtre dentro de cada consulta,** e não depois de juntar.

## Documentation Links

- Anthony Molinaro e Robert de Graaf, "SQL Cookbook", 2ª edição (O'Reilly, 2020): Capítulo 3, "Working with Multiple Tables", receita 3.1 "Stacking One Rowset atop Another", p. 29-31: doc
- [PostgreSQL Documentation: Combining Queries (UNION, INTERSECT, EXCEPT)](https://www.postgresql.org/docs/current/queries-union.html): doc
- [MySQL Reference Manual: UNION Clause](https://dev.mysql.com/doc/refman/8.0/en/union.html): doc
- [MySQL Reference Manual: Set Operations (INTERSECT, EXCEPT, since 8.0.31)](https://dev.mysql.com/doc/refman/8.0/en/set-operations.html): doc
- [SQL Server Documentation: Set Operators: UNION (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/language-elements/set-operators-union-transact-sql): doc
