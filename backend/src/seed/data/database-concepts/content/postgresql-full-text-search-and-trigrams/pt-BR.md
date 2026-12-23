---
version: 1.0
updatedAt: 2026-12-23
title: "Busca textual no PostgreSQL: tsvector e trigramas"
summary: "De 283 ms com ILIKE para 0,04 ms com um índice GIN. Como ordenar por relevância, achar \"coração\" quando alguém digita \"coracao\", tolerar erros de digitação, e onde a busca do PostgreSQL fica lenta."
---
## Objective

Montar uma boa busca de texto com o que o PostgreSQL já tem: palavras em qualquer forma, ordem por relevância, tolerância a erros de digitação e a acentos. Para muitos sistemas isso basta, sem mais um servidor para operar.

## Use Cases

- Buscar artigos, produtos ou mensagens por palavras.
- Substituir o `ILIKE '%termo%'`, que ficou lento.
- Sugerir "você quis dizer ...?" para um nome com erro de digitação.

## Deep Dive

### Por que o ILIKE não escala

Em 300 mil artigos, procurando uma palavra que existe em só um deles:

| Consulta | Tempo |
|---|---|
| `body ILIKE '%museum%'` | 283 ms, lê a tabela inteira |
| `search @@ websearch_to_tsquery('english', 'museum')` com um índice GIN | **0,04 ms** |

Além disso, `ILIKE '%running%'` não acha "runs", `ILIKE '%run%'` acha "brunch", e nenhum dos dois sabe qual resultado é o melhor.

### Palavras viram lexemas

```sql
SELECT to_tsvector('english', 'Databases were running queries');
-- 'databas':1 'queri':4 'run':3
```

O texto é dividido em palavras, as sem significado (`were`) saem, e o resto é reduzido ao radical. A busca passa pelo mesmo processo, então "run" acha "running". Formas irregulares ficam de fora: "ran" não vira "run". O número é a posição, usada para buscar frases.

**O idioma importa.** Com `'portuguese'`, "As consultas rodavam nos bancos" vira `'banc' 'consult' 'rod'`. Com `'simple'`, nada é reduzido: bom para códigos e nomes.

### Uma montagem completa

```sql
ALTER TABLE article ADD COLUMN search tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english', title), 'A') ||
    setweight(to_tsvector('english', body),  'B')) STORED;

CREATE INDEX article_search ON article USING gin (search);
```

A coluna gerada está sempre em dia, sem trigger. Os pesos dizem que o título vale mais que o corpo.

```sql
SELECT id, title, ts_rank(search, q) AS rank
FROM article, websearch_to_tsquery('english', 'garden network') q
WHERE search @@ q
ORDER BY rank DESC
LIMIT 20;
```

### Use websearch_to_tsquery para o que o usuário digita

Ela entende o que as pessoas já conhecem dos sites de busca e nunca dá erro de sintaxe:

```sql
SELECT websearch_to_tsquery('english', '"garden network" -coffee or run');
-- 'garden' <-> 'network' & !'coffe' | 'run'
```

`to_tsquery` exige operadores, e o texto de um usuário a quebra.

Para mostrar o trecho com a palavra destacada, use `ts_headline`, só nas 20 linhas da página. Ela lê o texto original e é lenta. E **não** torna seguro o HTML do texto: escape antes de mostrar.

### Acentos

Em português, quem digita "coracao" espera achar "coração":

| Palavra digitada sem acento | `'portuguese'` | com `unaccent` |
|---|---|---|
| cafe | acha | acha |
| pao, acao, coracao, indice | **não acha** | acha |

Crie uma configuração própria:

```sql
CREATE EXTENSION unaccent;
CREATE TEXT SEARCH CONFIGURATION pt (COPY = portuguese);
ALTER TEXT SEARCH CONFIGURATION pt
  ALTER MAPPING FOR hword, hword_part, word WITH unaccent, portuguese_stem;
```

Depois use `to_tsvector('pt', ...)` na coluna e na busca. Chamar `unaccent(title)` direto na coluna gerada falha com `generation expression is not immutable`.

### Erros de digitação: trigramas

A busca textual só acha palavras inteiras: procurar "musem" devolveu zero. A extensão `pg_trgm` compara pedaços de três letras:

```sql
CREATE EXTENSION pg_trgm;
CREATE INDEX article_title_trgm ON article USING gin (title gin_trgm_ops);

SELECT title, similarity(title, 'marathn') FROM article
WHERE title % 'marathn' ORDER BY 2 DESC LIMIT 3;
-- Marathon | 0.545
```

O mesmo índice também acelera `ILIKE '%arath%'`, que passou a 0,01 ms. Use para campos curtos: nomes, títulos, códigos. Um desenho comum: busca textual primeiro e, se nada vier, trigramas como sugestão.

### Onde fica lento

A palavra "garden" existe em 221 mil dos 300 mil artigos. Ordenar por relevância levou **93 ms**, e o índice não ajudou: `ts_rank` precisa calcular a nota de cada linha encontrada. O GIN sabe **quais** linhas têm a palavra, não quais são as melhores.

Saídas: filtrar antes (categoria, data), ordenar por data em vez de relevância, ou limitar os candidatos em uma subconsulta.

### O tamanho

| | Tamanho |
|---|---|
| Tabela, com a coluna `search` | 359 MB |
| Índice GIN da busca | 226 MB |
| Índice de trigramas do título | 8 MB |

Criar a coluna reescreveu a tabela em 7 segundos, com ela travada. Em uma tabela grande em produção, siga os passos de `postgresql-changing-large-tables-without-downtime`.

## Trade-offs

- **Quando ir para Elasticsearch ou OpenSearch**: contagem por facetas em milhões de resultados, relevância ajustada por um time, muitos idiomas no mesmo campo. Antes disso, um segundo sistema traz o trabalho de manter os dois sincronizados.
- **`ts_rank` não considera quão rara a palavra é no conjunto.** Motores com BM25 consideram, e costumam ordenar melhor.
- **Escrever fica mais caro.** Cada mudança no texto recalcula a coluna e atualiza o índice GIN.
- **Não entende significado.** "Carro" não acha "automóvel". Para isso há sinônimos, ou busca vetorial (veja `postgresql-vector-search-with-pgvector`). As duas juntas costumam ser melhores que cada uma sozinha.

## Documentation Links

- [PostgreSQL Documentation: Full Text Search](https://www.postgresql.org/docs/18/textsearch.html) - doc
- [PostgreSQL Documentation: Controlling Text Search](https://www.postgresql.org/docs/18/textsearch-controls.html) - doc
- [PostgreSQL Documentation: pg_trgm](https://www.postgresql.org/docs/18/pgtrgm.html) - doc
