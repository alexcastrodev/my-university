---
version: 1.1
updatedAt: 2026-12-24
title: "Índices de Busca de Texto Completo e Embeddings Vetoriais"
description: "Uma busca vetorial com filtro por loja pediu 490 resultados e devolveu 7, sem erro. Índice de palavras, trigramas e vetores no PostgreSQL, o que cada um encontra, e por que o filtro exige cuidado."
difficulty: Intermediate
readingTime: 6
tags:
  - Busca
  - Bancos de Dados Vetoriais
  - Armazenamento de Dados
  - Infraestrutura de IA
prerequisites:
  - "OLTP Storage Engines: B-Trees vs. LSM-Trees"
related:
  - label: "OLTP Storage Engines: B-Trees vs. LSM-Trees"
    slug: oltp-storage-btrees-vs-lsm-trees
  - label: "Designing a Search Autocomplete System"
    slug: search-autocomplete-system
---

## Visão Geral

Fiz 49 buscas por semelhança, cada uma pedindo os 10 produtos mais próximos de **uma loja**. A loja tinha 1.005 produtos. O esperado eram 490 resultados. Vieram **7**, e nenhum erro.

Um índice comum encontra valores exatos e faixas. Para buscar palavras, erros de digitação e significado, existem outros índices. Esta lição mostra três, o que cada um encontra, e a armadilha do filtro.

Fiz os testes com o PostgreSQL 18 e o pgvector.

## Buscar Palavras

Em 1 milhão de textos, procurei `waterproof`:

| Método | Tempo |
|---|---|
| `ILIKE '%waterproof%'`, sem índice | 517 ms |
| Índice de palavras (`tsvector` com GIN) | **0,1 ms** |
| Índice de trigramas (`pg_trgm`), com o mesmo `ILIKE` | 0,9 ms |

O índice de palavras é **invertido**: para cada palavra, guarda a lista dos textos onde ela aparece. Como no fim de um livro.

```mermaid
flowchart LR
    B["boot"] --> D1["textos 5, 10, 15"]
    W["waterproof"] --> D2["textos 5, 10, 90"]
    D1 --> R["os dois: 5, 10"]
    D2 --> R
```

```sql
ALTER TABLE doc ADD ts tsvector
  GENERATED ALWAYS AS (to_tsvector('english', body)) STORED;
CREATE INDEX ON doc USING gin (ts);

SELECT id FROM doc
WHERE ts @@ websearch_to_tsquery('english', 'waterproof boot');
```

Ele conhece a língua: `boot` encontra `boots`. Use a configuração da sua língua, como `'portuguese'`.

## Pedaços de Palavras e Erros de Digitação

O índice de palavras não encontra um pedaço do meio de uma palavra. O **trigrama** divide o texto em grupos de 3 letras. Ele deixa `ILIKE '%proof%'` rápido, e mede semelhança: `watrproof` e `waterproof` têm 0,62, de 0 a 1.

Os índices são grandes. Para uma tabela de 196 MB, 174 MB para palavras e 144 MB para trigramas.

## Buscar por Significado

"Sapato para chuva" não tem a palavra `waterproof`. Um modelo de **embedding** transforma o texto em uma lista de números, e textos com significado parecido têm números próximos.

Comparar com todos dá a resposta exata: 17,7 ms para 200 mil itens. O índice **HNSW** é mais rápido e **aproximado**: ele anda por um grafo de vizinhos e pode não achar todos.

| `hnsw.ef_search` | Certos, de 490 | Tempo |
|---|---|---|
| 10 | 329 | 0,25 ms |
| 40 (o padrão) | 400 | 0,34 ms |
| 200 | **490** | 0,62 ms |

O padrão deixou 18% de fora. Meus vetores são artificiais, então meça com os seus: compare com a busca exata, sem o índice.

## A Armadilha do Filtro

```sql
SELECT id FROM item WHERE shop = 7
ORDER BY emb <-> $1 LIMIT 10;
```

O índice primeiro acha os 40 mais próximos de **todas as lojas**, e só depois aplica o filtro. Quase nenhum é da loja 7.

| Com o filtro por loja | Devolvidos, de 490 | Certos |
|---|---|---|
| Padrão | **7** | 7 |
| `SET hnsw.iterative_scan = strict_order` | 490 | 234 |
| Índice comum em `shop`, sem HNSW | 490 | **490**, em 0,3 ms |

Se o filtro deixa poucas linhas, um índice comum no filtro e a conta exata são melhores: mais rápidos e sem erros. Se deixa muitas, use `iterative_scan` e aumente o `ef_search`.

## Qual Usar

| O usuário digita | Use |
|---|---|
| Palavras que estão no texto | índice de palavras |
| Um código, um pedaço de nome, com erros | trigramas |
| Uma pergunta, com outras palavras | vetores |
| Qualquer um deles | palavras e vetores, e junte as duas listas |

Vetores são ruins com códigos exatos, como `SKU-4471`. Por isso a última linha é a mais comum em buscas boas.

Comece no PostgreSQL. Vá para Elasticsearch ou OpenSearch quando precisar de relevância refinada, contagens por categoria em grandes volumes ou muitas línguas.

## Trade-offs

- **Mais tipos de busca** são mais índices, e escritas mais lentas.
- **Um índice aproximado** troca respostas certas por velocidade. Decida quantas aceita perder.
- **Ao trocar o modelo de embedding**, todos os vetores precisam ser recalculados.

## Perguntas de Entrevista

- O que é um índice invertido?
- Por que uma busca vetorial com filtro pode devolver menos resultados que o pedido?
- Como descobrir quantas respostas certas o índice HNSW está perdendo?
- Quando vetores são piores que uma busca por palavras?

## Referências

- [Martin Kleppmann, "Designing Data-Intensive Applications", 2nd Edition (O'Reilly) — Capítulo 4, "Storage and Retrieval", seção "Multidimensional and Full-Text Indexes"](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/)
- [Elastic Docs — How full-text search works (inverted index, analysis, BM25 relevance scoring)](https://www.elastic.co/docs/solutions/search/full-text/how-full-text-works)
- [Yu. A. Malkov, D. A. Yashunin — "Efficient and robust approximate nearest neighbor search using Hierarchical Navigable Small World graphs" (arXiv:1603.09320)](https://arxiv.org/abs/1603.09320)
- [pgvector — PostgreSQL extension documentation (HNSW and IVFFlat index types)](https://github.com/pgvector/pgvector)
