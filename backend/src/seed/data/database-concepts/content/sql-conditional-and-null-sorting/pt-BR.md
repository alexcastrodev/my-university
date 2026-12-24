---
version: 1.1
updatedAt: 2026-12-24
title: "Ordenação Condicional: NULLs e Ordem Dependente de Dado em SQL"
summary: Como colocar os vazios no fim, usar uma ordem sua, como urgente primeiro, e ordenar números em texto e nomes com acentos.
---
## Objective

O `ORDER BY` pode ordenar por qualquer cálculo, não só por uma coluna. Esta lição mostra como escolher o lugar dos valores vazios, como usar uma ordem sua, como "urgente primeiro", e duas surpresas: números salvos como texto e nomes com acentos.

## Use Cases

- Mostrar as melhores notas primeiro, sem as vazias no topo.
- Ordenar tarefas por prioridade.
- Descobrir por que `10` vem antes de `9`.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Os vazios vão para o topo

```sql
select name from students order by grade desc;
-- Bia (NULL), Zeca (NULL), Ana, Élio, caio

select name from students order by grade desc nulls last;
-- Ana, Élio, caio, Bia, Zeca
```

No PostgreSQL, o `NULL` conta como o **maior** valor. Por isso ele aparece primeiro com `desc`. No MySQL e no SQL Server, conta como o menor. Se você precisa do mesmo resultado em todos:

```sql
order by case when grade is null then 1 else 0 end, grade desc
```

### Uma ordem sua

```sql
select name
from tickets
order by case status
           when 'urgent' then 1
           when 'open'   then 2
           else 3
         end,
         name;
```

O `case` transforma cada status em um número, e o banco ordena por ele. Se a mesma ordem aparece em várias consultas, salve o número em uma tabela de status.

### Números salvos como texto

| Ordem | Resultado |
|---|---|
| `order by v` (texto) | `10`, `2`, `9` |
| `order by v::int` | `2`, `9`, `10` |

Um texto é comparado letra por letra, e `1` vem antes de `2`. A solução correta é mudar o tipo da coluna.

### Acentos e maiúsculas

| Ordem | Resultado |
|---|---|
| `order by name` | Ana, Bia, caio, Élio, Zeca |
| `order by name collate "C"` | Ana, Bia, Zeca, caio, Élio |

A regra se chama **collation**. A `"C"` compara só os códigos: primeiro as maiúsculas, depois as minúsculas, depois os acentos. É mais rápida, e ruim para pessoas lerem. Se uma lista saiu estranha em um ambiente só, compare a collation dos dois bancos.

### O índice precisa ter a mesma ordem

Criei o índice `(score desc nulls last)` e pedi os 5 melhores:

| Consulta | Plano |
|---|---|
| `order by score desc nulls last limit 5` | lê o índice e para |
| `order by score desc limit 5` | lê a tabela inteira e ordena |

Era um detalhe no texto, e a segunda não usou o índice.

## Trade-offs

- **Ordenar por uma expressão não usa um índice comum.** Crie um índice na mesma expressão se a tabela for grande.
- **Nunca monte o `ORDER BY` com um texto que vem do usuário.** Parâmetros não funcionam ali. Escolha em uma lista de colunas permitidas.
- **Não ordene em uma subconsulta ou em uma view.** Só o último `ORDER BY` é garantido.

## Documentation Links

- [Anthony Molinaro and Robert de Graaf, "SQL Cookbook", 2nd Edition (O'Reilly, 2020), Chapter 2, "Sorting Query Results", recipes 2.5-2.6, p. 21-27] - doc
- [PostgreSQL Documentation: ORDER BY Clause (NULLS FIRST/LAST, added in 8.3)](https://www.postgresql.org/docs/current/queries-order.html) - doc
- [MySQL Reference Manual: Working with NULL Values](https://dev.mysql.com/doc/refman/8.4/en/null-values.html) - doc
- [SQL Server Documentation: ORDER BY Clause (no native NULLS FIRST/LAST; CASE-based conditional sort example)](https://learn.microsoft.com/en-us/sql/t-sql/queries/select-order-by-clause-transact-sql) - doc
