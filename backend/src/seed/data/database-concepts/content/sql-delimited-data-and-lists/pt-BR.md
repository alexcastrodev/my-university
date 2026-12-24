---
version: 1.1
updatedAt: 2026-12-24
title: "Dados Delimitados: De Linhas para Listas e de Volta"
summary: Como juntar linhas em uma lista e desfazer uma lista com vírgulas, e por que buscar nela devolve linhas erradas.
---
## Objective

Uma coluna com `'red,blue,green'` parece prática, até alguém precisar buscar nela. Esta lição mostra como transformar linhas em uma lista para exibir, como desfazer uma lista que já existe e por que você não deve salvar dados assim.

## Use Cases

- Mostrar as etiquetas de cada produto em uma linha.
- Transformar uma coluna com vírgulas em linhas.
- Decidir entre texto, `array` e outra tabela.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### De linhas para uma lista

```sql
select order_id, string_agg(tag, ', ' order by tag) as tags
from order_tags
group by order_id;
```

- O `order by` vai **dentro**. Sem ele, a ordem pode mudar.
- O `string_agg` pula os `null`. O `array_agg` os mantém.
- Se um valor tem uma vírgula, a lista fica ambígua: `c,d` era uma etiqueta só, e parece duas. Para outro programa ler, use `json_agg`.

### De uma lista para linhas

```sql
select trim(t.value) as value, t.position
from string_to_table('a, b,,c', ',') with ordinality as t(value, position);
```

Ele devolveu `a`, `b`, um vazio e `c`. O `trim` tira os espaços, o `with ordinality` dá a posição, e `where trim(t.value) <> ''` tira os vazios.

Para pegar só uma parte, `split_part('a,b,c', ',', 2)` dá `b`. Uma posição que não existe dá um texto vazio, não um erro.

### Buscar em uma lista de texto

Procurei a etiqueta `t12` em 300.000 produtos:

| Forma | Linhas | Tempo |
|---|---|---|
| `tags like '%t12%'` | **6.660**, errado | |
| `'t12' = any(string_to_array(tags, ','))` | 60 | 27 ms |
| coluna `array`, com um índice GIN: `tags @> array['t12']` | 60 | 0,5 ms |
| tabela com uma linha por etiqueta, com um índice | 60 | 0,3 ms |

O `like` também achou `t120`, `t1200` e outras.

### Qual escolher

| | Tabela | `array` | Texto com vírgulas |
|---|---|---|---|
| Chave estrangeira | sim | não | não |
| Impede repetição | sim | não | não |
| Tem mais dados (data, autor) | sim | não | não |
| Fácil de ler | precisa de um `join` | sim | sim |

Use uma **tabela** por padrão. Use um `array` para etiquetas simples, que não apontam para outra tabela. Use texto com vírgulas só para mostrar ou exportar.

### Saia da lista de texto

```sql
insert into product_tags (product_id, tag)
select distinct p.id, trim(t.value)
from products p
cross join lateral string_to_table(p.tags, ',') as t(value)
where trim(t.value) <> '';
```

## Trade-offs

- **Um array enviado como parâmetro é ótimo para buscar vários ids:** `where id = any($1)` funciona com uma lista vazia, e `in ()` dá erro.
- **No MySQL, o `group_concat` corta o texto em 1.024 bytes** por padrão. Aumente o `group_concat_max_len`.
- **Em um relatório com milhares de itens, uma lista em uma linha não ajuda.** Mostre os primeiros e a quantidade.

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 6, "Working with Strings", recipes 6.10, 6.11, 6.14, p. 132-136, 153-160] - doc
- [PostgreSQL Documentation: Aggregate Functions (string_agg)](https://www.postgresql.org/docs/current/functions-aggregate.html) - doc
- [PostgreSQL Documentation: String Functions and Operators (split_part, string_to_array, string_to_table)](https://www.postgresql.org/docs/current/functions-string.html) - doc
- [MySQL Reference Manual: Aggregate Function Descriptions (GROUP_CONCAT, group_concat_max_len)](https://dev.mysql.com/doc/refman/8.4/en/aggregate-functions.html) - doc
- [Microsoft Learn: STRING_AGG (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/string-agg-transact-sql) - doc
- [Microsoft Learn: STRING_SPLIT (Transact-SQL)](https://learn.microsoft.com/en-us/sql/t-sql/functions/string-split-transact-sql) - doc
