---
version: 1.0
updatedAt: 2026-12-23
title: "Busca vetorial no PostgreSQL com pgvector"
summary: "Busca por significado sem outro banco. O índice HNSW é rápido porque aceita errar: com dados difíceis e a configuração padrão, achou só 23% dos vizinhos certos. Como medir, ajustar e filtrar sem receber uma lista vazia."
---
## Objective

Buscar por significado dentro do PostgreSQL com a extensão **pgvector**: guardar o vetor de cada texto, achar os mais próximos, e saber quanto o índice **erra** em troca da velocidade.

## Use Cases

- Achar os trechos relevantes para dar a um modelo de linguagem (RAG).
- "Produtos parecidos" e "artigos relacionados".
- Detectar duplicatas escritas de formas diferentes.

## Deep Dive

### O básico

Um modelo transforma cada texto em uma lista de números, o **embedding**. Textos com significado parecido têm vetores próximos.

```sql
CREATE EXTENSION vector;
CREATE TABLE doc (
    id        bigint PRIMARY KEY,
    tenant    int NOT NULL,
    content   text NOT NULL,
    embedding vector(128) NOT NULL       -- o tamanho depende do modelo
);

SELECT id, content FROM doc
ORDER BY embedding <=> $1                -- distância de cosseno até o vetor da pergunta
LIMIT 10;
```

| Operador | Distância | Classe do índice |
|---|---|---|
| `<=>` | cosseno | `vector_cosine_ops` |
| `<->` | euclidiana | `vector_l2_ops` |
| `<#>` | produto interno (negativo) | `vector_ip_ops` |

O vetor da pergunta e os da tabela precisam vir do **mesmo modelo**.

### Sem índice é exato, e pode bastar

Com 50 mil vetores de 128 dimensões, ler todos levou **9 ms**, com a resposta exata. Se cada cliente tem alguns milhares de documentos, filtre por cliente e esqueça o índice vetorial.

### HNSW: rápido e aproximado

```sql
CREATE INDEX doc_hnsw ON doc USING hnsw (embedding vector_cosine_ops);
```

O HNSW, de Malkov e Yashunin, é um grafo em camadas: a busca começa em uma camada com poucos pontos, salta para a região mais próxima e desce refinando. Ela não olha tudo, então pode deixar de devolver um vizinho que existe. A fração que ela acerta é o **recall**.

`hnsw.ef_search` diz quantos candidatos manter durante a busca. O padrão é 40.

### O recall depende dos seus dados

Os mesmos 50 mil vetores, 100 perguntas, dois conjuntos de dados:

| `ef_search` | Dados fáceis | Dados difíceis | Tempo (difíceis) |
|---|---|---|---|
| 10 | 1,00 | 0,06 | 0,14 ms |
| 40 (padrão) | 1,00 | **0,23** | 0,47 ms |
| 200 | 1,00 | 0,65 | 1,6 ms |
| 1000 | não medido | 0,97 | 6,9 ms |

Os fáceis têm uma estrutura de 12 dimensões escondida nas 128. Os difíceis são ruído puro, o pior caso. Embeddings reais ficam no meio. Em um terceiro conjunto, com 200 grupos muito separados, o recall parou em 0,93 mesmo com `ef_search` em 200.

Nenhum erro aparece. A consulta responde rápido, com 10 linhas, e algumas estão erradas.

### Meça o seu

```sql
BEGIN;
SET LOCAL enable_indexscan = off;        -- resposta exata
SELECT id FROM doc ORDER BY embedding <=> $1 LIMIT 10;
COMMIT;
```

Faça isso para umas 100 perguntas reais, compare com a resposta do índice, e escolha o `ef_search` que chega ao recall de que você precisa. Se não chegar, crie um índice mais denso: nos dados difíceis, `WITH (m = 32, ef_construction = 200)` levou o recall de 0,65 para 0,92 com o mesmo `ef_search` de 200, no dobro do tempo.

### Filtro e vetor juntos

```sql
SELECT id FROM doc WHERE tenant = 7
ORDER BY embedding <=> $1 LIMIT 10;
```

O cliente 7 tem 100 dos 50 mil documentos. Forçando o índice HNSW:

| | Linhas | Tempo |
|---|---|---|
| `hnsw.iterative_scan = off` | **0** | 0,4 ms |
| `strict_order` | 10 | 12 ms |
| índice comum em `tenant`, e ordenação exata | 10 | **0,15 ms** |

Com `off`, o índice traz 40 candidatos, nenhum é do cliente 7, e a resposta fica vazia. Desde o pgvector 1.0, o padrão para HNSW é a busca iterativa, que continua procurando. Nas versões anteriores o padrão é `off`, e esse defeito é comum.

Mesmo iterativa, ela para depois de `hnsw.max_scan_tuples` (20 mil). Em uma tabela com 100 mil documentos, devolveu 7 dos 10. A melhor opção foi a mais simples: um índice em `tenant`. O planejador o escolheu sozinho.

### O índice que não é usado

O operador precisa casar com a classe do índice. Com um índice de `vector_cosine_ops`, ordenar por `<->` lê a tabela inteira, sem aviso. Sem `LIMIT` ele também não é usado. Confira com `EXPLAIN`.

### Tamanho

| 50 mil vetores de 128 | |
|---|---|
| Tabela | 28 MB |
| Índice HNSW | 40 MB |
| Índice HNSW com `halfvec` | 27 MB |

`halfvec` usa 2 bytes por número em vez de 4. Com modelos de 1.536 dimensões, multiplique por cerca de 12. A busca com HNSW só é rápida quando o índice cabe na memória.

```sql
CREATE INDEX ON doc USING hnsw ((embedding::halfvec(128)) halfvec_cosine_ops);
```

A consulta precisa ter a mesma conversão.

### Significado não é tudo

Uma busca vetorial por "erro ORA-01555" pode trazer textos sobre erros em geral. Códigos, nomes e termos exatos são assunto da busca textual. A solução comum é fazer as duas e juntar pela posição (veja `postgresql-full-text-search-and-trigrams`).

## Trade-offs

- **Uma vantagem de ficar no PostgreSQL**: o texto, a permissão e o vetor mudam na mesma transação, e o filtro é um `WHERE` comum.
- **Um banco especializado** faz sentido com centenas de milhões de vetores, ou quando a busca disputa memória com o resto do sistema.
- **Trocar o modelo exige recalcular tudo.** Guarde o nome do modelo, e crie uma coluna nova em vez de misturar.
- **O mais próximo nem sempre está perto.** Há sempre 10 resultados, mesmo para uma pergunta sem resposta. Defina uma distância máxima.
- **Construir o índice é pesado.** Faça depois da carga inicial, com `maintenance_work_mem` alto.

## Documentation Links

- [pgvector](https://github.com/pgvector/pgvector) - doc
- [Yu. A. Malkov e D. A. Yashunin, "Efficient and Robust Approximate Nearest Neighbor Search Using Hierarchical Navigable Small World Graphs", IEEE TPAMI, 2018](https://doi.org/10.1109/TPAMI.2018.2889473) - paper
