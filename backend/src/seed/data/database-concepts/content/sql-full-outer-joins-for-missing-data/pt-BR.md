---
version: 1.1
updatedAt: 2026-12-24
title: "Retornando Dados Faltantes das Duas Tabelas com FULL OUTER JOIN"
summary: Como comparar duas listas, como o banco e o seu sistema, e mostrar o que falta de cada lado com o FULL JOIN.
---
## Objective

O banco diz que houve 3 pagamentos. O seu sistema também tem 3. São os mesmos? O `FULL JOIN` coloca as duas listas lado a lado e mostra o que falta em cada uma. Esta lição monta essa comparação e mostra os cuidados com filtros e `NULL`.

## Use Cases

- Comparar o extrato do banco com o seu sistema.
- Comparar o estoque de dois sistemas.
- Achar o que falta em **qualquer** um dos lados.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Qual `join` mostra o quê

| | Só na esquerda | Nas duas | Só na direita |
|---|---|---|---|
| `join` | | sim | |
| `left join` | sim | sim | |
| `full join` | sim | sim | sim |

### A comparação

```sql
select coalesce(b.ref, s.ref) as ref,
       b.amount as bank,
       s.amount as system,
       case
         when b.id is null then 'missing in the bank'
         when s.id is null then 'missing in the system'
         when b.amount <> s.amount then 'different amount'
         else 'ok'
       end as situation
from bank b
full join system_payments s on s.ref = b.ref
order by ref;
```

| ref | bank | system | situation |
|---|---|---|---|
| a | 10 | 10 | ok |
| b | 20 | 25 | different amount |
| c | `NULL` | 30 | missing in the bank |
| d | 40 | `NULL` | missing in the system |

Três detalhes:

- **O `coalesce` na chave:** sem ele, o `ref` sai vazio nas linhas que existem de um lado só.
- **Para saber quem falta, teste o `id`,** que nunca é `NULL` em uma linha que existe. Se você testa uma coluna que pode ficar vazia, confunde "a linha não existe" com "o valor está vazio".
- **Só os problemas:** `where b.amount is distinct from s.amount`. Com `<>`, as linhas que faltam somem, porque um lado é `NULL`.

### Um `where` pode desfazer tudo

```sql
from bank b full join system_payments s on s.ref = b.ref
where b.amount > 5      -- tira tudo o que falta no banco
```

Para comparar só um mês, filtre **antes**, em cada tabela:

```sql
from (select * from bank            where day >= date '2026-01-01') b
full join (select * from system_payments where day >= date '2026-01-01') s on s.ref = b.ref
```

### Linhas sem referência

Duas linhas com `ref` igual a `NULL` não combinam, porque `NULL = NULL` não é verdadeiro. No meu teste, cada uma apareceu sozinha, como se faltasse do outro lado. Isso está certo: uma pessoa precisa olhar para elas.

### Limites

- No PostgreSQL, a condição precisa usar `=`. Com `<`, ele dá o erro `FULL JOIN is only supported with merge-joinable or hash-joinable join conditions`.
- O MySQL não tem `full join`. Faça um `left join` e acrescente com `union all` o que só existe na direita.

## Trade-offs

- **A chave precisa ser única dos dois lados.** Com um `ref` repetido, as linhas se multiplicam.
- **Para mais de duas listas,** um `union all` com uma coluna de origem e um `group by` é mais simples.
- **Se você só quer saber se as tabelas são iguais,** veja `sql-comparing-two-tables-for-equality`.

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 3, "Working with Multiple Tables", recipe 3.11, p. 60-63] - doc
- [PostgreSQL Documentation: Joined Tables (FULL [OUTER] JOIN)](https://www.postgresql.org/docs/current/queries-table-expressions.html) - doc
- [MySQL Reference Manual: JOIN Clause (no native FULL OUTER JOIN)](https://dev.mysql.com/doc/refman/8.0/en/join.html) - doc
- [Oracle Database SQL Language Reference: Joins (ANSI outer join syntax since Oracle 9i)](https://docs.oracle.com/en/database/oracle/oracle-database/23/sqlrf/SELECT.html) - doc
