---
version: 1.0
updatedAt: 2026-12-23
title: "PostgreSQL: tipos de índice e quando usar cada um"
summary: "B-tree, GIN, BRIN, índices parciais e de cobertura, com tamanho e tempo medidos em 2 milhões de linhas: um BRIN de 24 kB contra um B-tree de 43 MB."
---
## Objective

Escolher o tipo de índice pela pergunta que a consulta faz. O B-tree responde igualdade, intervalos e ordenação, e é a escolha certa na maior parte das vezes. GIN, BRIN, índices parciais e de cobertura resolvem casos em que um B-tree comum é grande demais ou simplesmente não serve.

## Use Cases

- Uma tela lista os 10 pedidos pendentes mais antigos, em uma tabela onde quase tudo já foi concluído.
- Uma tabela de eventos com bilhões de linhas, sempre consultada por período.
- Uma busca por um pedaço de texto no meio de um nome, ou por uma chave dentro de uma coluna `jsonb`.

## Deep Dive

Medido no PostgreSQL 18, com uma tabela `orders` de 2 milhões de linhas (240 MB).

### A escolha em uma tabela

| Tipo | Responde | Exemplo |
|---|---|---|
| B-tree | `=`, `<`, `>`, `BETWEEN`, `ORDER BY`, prefixo de texto | chaves, datas, status |
| GIN | "contém", com vários valores por linha | `jsonb`, arrays, texto completo, pedaços de texto |
| BRIN | intervalos, em uma tabela enorme gravada em ordem | eventos por data |
| GiST | sobreposição e proximidade | períodos, geografia |

E três variações que valem para um B-tree: com várias colunas, **parcial** (`WHERE`) e **de cobertura** (`INCLUDE`).

### O tamanho de cada um

| Índice | Tamanho |
|---|---|
| B-tree em `customer_id` incluindo `total` | 60 MB |
| B-tree em `created_at` | 43 MB |
| B-tree em `customer_id` | 18 MB |
| GIN em `payload` (`jsonb`) | 13 MB |
| B-tree em `created_at`, só os pendentes | 416 kB |
| BRIN em `created_at` | 24 kB |

### Parcial: indexe só o que você procura

```sql
CREATE INDEX ON orders (created_at) WHERE status = 'pending';

SELECT * FROM orders WHERE status = 'pending' ORDER BY created_at LIMIT 10;
```

Com o índice comum em `created_at`, o PostgreSQL passou por 1.764 pedidos que não interessavam até achar 10 pendentes: 35 páginas. Com o índice parcial, 11 páginas, e o índice é 100 vezes menor. A consulta precisa repetir a condição do índice, ou ele não é usado.

### De cobertura: responda sem visitar a tabela

```sql
CREATE INDEX ON orders (customer_id) INCLUDE (total);

SELECT sum(total) FROM orders WHERE customer_id = 4242;
-- Index Only Scan, Heap Fetches: 0, 4 páginas
```

Se todas as colunas da consulta estão no índice, a tabela não é lida. `Heap Fetches` deve ficar perto de zero. Se estiver alto, o `VACUUM` está atrasado, porque é ele que marca quais páginas podem pular a conferência.

### BRIN: 24 kB para 2 milhões de linhas

O BRIN guarda só o mínimo e o máximo de cada bloco de 128 páginas. Para achar um dia:

| Tabela | Índice | Páginas lidas | Tempo |
|---|---|---|---|
| gravada em ordem de data | B-tree, 43 MB | 20 | 0,7 ms |
| gravada em ordem de data | BRIN, 24 kB | 261 | 1,1 ms |
| linhas embaralhadas | BRIN | 30.826 (todas) | 154 ms |

Ele é excelente quando a ordem física acompanha a coluna, e inútil quando não acompanha. Antes de criar, confira: `SELECT correlation FROM pg_stats WHERE tablename = 'orders' AND attname = 'created_at'`. Deve estar perto de 1 ou de -1.

### Texto: prefixo e meio

```sql
SELECT * FROM people WHERE name LIKE 'abc12%';    -- um B-tree comum NÃO foi usado
SELECT * FROM people WHERE name LIKE '%abc12%';   -- nenhum B-tree ajuda
```

- **Prefixo**: em um banco com ordenação linguística, como `en_US.utf8`, crie o índice com `text_pattern_ops`: `CREATE INDEX ON people (name text_pattern_ops)`.
- **Meio**: use trigramas. `CREATE EXTENSION pg_trgm; CREATE INDEX ON people USING gin (name gin_trgm_ops)`. Em 300 mil nomes, de 22 ms para 0,5 ms.

### Várias colunas: a ordem importa

Um índice em `(status, customer_id)` funciona como uma lista telefônica: ordenado pela primeira, e depois pela segunda. Ponha antes as colunas comparadas com `=`, e depois delas a do intervalo ou da ordenação.

Desde o PostgreSQL 18, o **skip scan** consegue usar esse índice mesmo quando a consulta só tem `customer_id`: ele salta entre os valores de `status`. No teste, fez 7 buscas no índice e levou 0,115 ms. Funciona bem porque `status` tem só 3 valores. Com milhares de valores, não compensa.

## Trade-offs

- **Cada índice é pago em toda gravação.** Inserir 200 mil linhas levou 108 ms em uma tabela sem índices e 1.254 ms com seis. Procure os que ninguém usa: `SELECT * FROM pg_stat_user_indexes WHERE idx_scan = 0`, lembrando que uma réplica tem a sua própria contagem.
- **Um `CREATE INDEX` comum bloqueia gravações.** Em produção, use `CREATE INDEX CONCURRENTLY` (veja `postgresql-concurrent-index-creation`).
- **Dois índices com o mesmo começo costumam ser um a mais.** `(a)` é redundante quando existe `(a, b)`, exceto quando `(a)` é bem menor e muito usado.
- **Um índice não conserta uma estimativa errada.** Leia o plano antes de criar um (veja `postgresql-explain-and-the-query-planner`).

## Documentation Links

- [PostgreSQL Documentation: Index Types](https://www.postgresql.org/docs/18/indexes-types.html) - doc
- [PostgreSQL Documentation: Partial Indexes](https://www.postgresql.org/docs/18/indexes-partial.html) - doc
- [PostgreSQL Documentation: BRIN Indexes](https://www.postgresql.org/docs/18/brin.html) - doc
- [PostgreSQL Documentation: pg_trgm](https://www.postgresql.org/docs/18/pgtrgm.html) - doc
- [Comer, "The Ubiquitous B-Tree", ACM Computing Surveys, 1979](https://doi.org/10.1145/356770.356776) - paper
