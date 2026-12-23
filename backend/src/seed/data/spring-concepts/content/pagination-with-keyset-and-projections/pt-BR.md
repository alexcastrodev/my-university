---
version: 1.0
updatedAt: 2026-12-23
title: "Paginação com keyset e projeções no Spring Data"
summary: "Na linha 800 mil, o OFFSET levou 412 ms e o keyset pronto do Spring Data, 491 ms. A mesma consulta com comparação de tupla levou 2 ms. Por que isso acontece, e quanto se ganha trazendo só as colunas da tela."
---
## Objective

Paginar tabelas grandes sem que as últimas páginas fiquem lentas, e trazer do banco só as colunas que a tela mostra. E ver por que a paginação por keyset pronta no Spring Data pode **não** ser mais rápida no PostgreSQL.

## Use Cases

- Uma lista com rolagem infinita.
- Uma API que outros percorrem do começo ao fim.
- Uma tela de lista que carrega entidades com textos grandes sem usá-los.

## Deep Dive

A tabela das medições tem 1 milhão de artigos, com um índice em `(created_at DESC, id DESC)`.

### Page, Slice e quanto custa cada um

```java
Page<Article> findAllBy(Pageable pageable);     // também conta o total
Slice<Row>    findSliceBy(Pageable pageable);   // só sabe se há uma próxima
```

| | Primeira página | Página 40.000 |
|---|---|---|
| `Page` | **3.500 ms**, 2 consultas | 678 ms |
| `Slice` | 3 ms, 1 consulta | **412 ms** |

`Page` roda um `count(*)` na tabela inteira toda vez (a primeira foi mais lenta porque os dados ainda não estavam na memória). Pergunte-se se alguém precisa de "página 1 de 50.000".

`Slice` resolve a contagem, mas não a profundidade. `OFFSET 800000` faz o banco ler e descartar 800 mil linhas.

### Keyset: continue de onde parou

Em vez de "pule 800 mil", diga "depois desta":

```java
Window<Row> findFirst20By(ScrollPosition position, Sort sort);

var sort = Sort.by("createdAt").descending().and(Sort.by("id").descending());
var first = repository.findFirst20By(ScrollPosition.keyset(), sort);
var next  = repository.findFirst20By(first.positionAt(first.size() - 1), sort);
```

O `id` no fim é obrigatório: sem desempate, linhas com a mesma data se repetem ou somem entre as páginas.

### A surpresa

| Na profundidade 800 mil | Tempo |
|---|---|
| `Slice` com `OFFSET` | 412 ms |
| `Window` com o keyset do Spring Data | **491 ms** |
| o mesmo keyset, escrito à mão | **2 ms** |

O keyset foi tão lento quanto o offset. O `EXPLAIN` mostra por quê. O Spring Data gera isto:

```sql
WHERE created_at < ? OR (created_at = ? AND id < ?)
-- Index Scan ... Filter: (...)   Rows Removed by Filter: 799996
```

Com `OR`, o PostgreSQL usa o índice só para a ordem, e descarta linha por linha desde o começo. Comparando as duas colunas **juntas**, ele salta direto para o lugar:

```sql
WHERE (created_at, id) < (?, ?)
-- Index Scan ... Index Cond: (ROW(created_at, id) < ROW(...))
```

O HQL aceita essa sintaxe:

```java
@Query("""
    select new app.Row(a.id, a.title, a.createdAt) from Article a
    where (a.createdAt, a.id) < (:createdAt, :id)
    order by a.createdAt desc, a.id desc limit 20""")
List<Row> after(Instant createdAt, Long id);
```

Funciona quando todas as colunas vão na mesma direção. Com **uma só** coluna, que seja única, o `Window` do Spring Data também foi rápido: ordenando só por `id`, 1,5 ms. Se o identificador cresce com o tempo (uma sequência, UUIDv7), essa é a solução mais simples.

Confirme sempre com `EXPLAIN`, em uma página profunda e com volume real. Com mil linhas, tudo parece bom.

### O cursor para o cliente

Não exponha as colunas. Junte, codifique, e envie como um texto opaco:

```json
{ "items": [...], "next": "MjAyNi0wMS0wMVQwNTozMzoyMFp8MjAwMDA1" }
```

O cliente só devolve. Ao receber, valide como qualquer outra entrada. Se ele traz uma permissão ou um filtro, assine.

### Projeções: menos colunas

```java
record Row(Long id, String title, Instant createdAt) { }

List<Row> findTop1000ByOrderByIdAsc();
```

O Spring Data reconhece o `record` e seleciona só as colunas dele. Lendo 1.000 linhas de uma tabela com um texto de 2 kB:

| | Tempo |
|---|---|
| entidades | 8,0 ms |
| records | **2,6 ms** |

A entidade também fica no contexto de persistência, com uma cópia para detectar mudanças. Para telas e APIs que só leem, prefira uma projeção.

## Trade-offs

- **Keyset não salta para a página 37.** Só próxima e anterior. Para uma tabela com números, use `OFFSET` e limite até onde se pode ir.
- **A ordem precisa de um índice.** Cada nova combinação de ordem e filtro pede um índice próprio.
- **Valores nulos complicam a comparação.** Ordene por colunas `NOT NULL`.
- **Com `OFFSET`, linhas novas deslocam as páginas**, e o usuário vê itens repetidos. O keyset não tem esse problema.
- **Para o total, uma estimativa pode bastar.** "Mais de 1.000 resultados" é barato: conte com um limite.

## Documentation Links

- [Spring Data: Scrolling](https://docs.spring.io/spring-data/commons/reference/repositories/scrolling.html) - doc
- [Spring Data JPA: Projections](https://docs.spring.io/spring-data/jpa/reference/repositories/projections.html) - doc
- [Markus Winand: No Offset](https://use-the-index-luke.com/no-offset) - doc
