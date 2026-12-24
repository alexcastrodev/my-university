---
version: 1.1
updatedAt: 2026-12-24
title: "Busca Vetorial e o Tipo VECTOR: Embeddings Nativos no Cassandra 5.0"
summary: Busca por significado no Cassandra 5, e por que medir quantos resultados certos ela acha.
---
## Objective

Desde a versão 5, o Cassandra guarda vetores e busca por significado. No meu teste, pedir os 10 mais próximos achou só **26%** dos certos. Pedindo 100, 78%. Esta lição mostra como criar, e por que você precisa medir a qualidade antes de confiar.

## Use Cases

- Buscar textos parecidos em dados que já estão no Cassandra.
- Dar documentos a um modelo de IA (RAG).
- Comparar com outras opções antes de escolher.

## Deep Dive

Rodei tudo com Cassandra 5.0.

### Criar

```sql
CREATE TABLE app.docs (
  id    int PRIMARY KEY,
  lang  text,
  title text,
  e     vector<float, 3>
);

CREATE INDEX docs_e ON app.docs (e) USING 'sai'
WITH OPTIONS = {'similarity_function': 'cosine'};

CREATE INDEX docs_lang ON app.docs (lang) USING 'sai';
```

O número é o tamanho do vetor do seu modelo de IA: 768, 1024, 1536. Um de outro tamanho é recusado, com um erro claro. O Cassandra avisa ao criar o índice: esta busca é **experimental**.

### Buscar

```sql
SELECT id, title, similarity_cosine(e, [1, 0, 0]) AS score
FROM app.docs
ORDER BY e ANN OF [1, 0, 0]
LIMIT 10;
```

`ANN` quer dizer aproximado: não compara com todos, e pode errar. O `LIMIT` é obrigatório.

### Quanto ele erra

20.000 vetores aleatórios de 64 números. Para cada busca, calculei os 10 realmente mais próximos, e comparei:

| Busca | Certos encontrados |
|---|---|
| `LIMIT 10` | **26%** |
| `LIMIT 100`, ficando com os 10 melhores | 78% |
| Com um filtro que deixa 1% dos documentos, `LIMIT 10` | 84% |

Vetores aleatórios são o pior caso: os de textos reais formam grupos, e o resultado costuma ser bem melhor. Mas isso mostra que você precisa **medir com os seus dados**. Ao contrário de outros bancos, aqui não há um parâmetro "quantos candidatos": o jeito é pedir mais, e reordenar na aplicação.

Levou entre 3 e 8 ms.

### Com um filtro

```sql
SELECT id, title FROM app.docs
WHERE lang = 'pt'
ORDER BY e ANN OF [1, 0, 0]
LIMIT 10;
```

A coluna do filtro precisa de um índice SAI. O filtro trabalha junto com a busca: pedi 10, e recebi 10.

### Limites desta versão

- Só com consistência `ONE` ou `LOCAL_ONE`.
- Sem páginas: peça tudo de uma vez.
- Sem a partition key, pergunta a todos os nós.

### Qual banco?

| Você já tem | Use |
|---|---|
| PostgreSQL | `pgvector` |
| MongoDB, DynamoDB | a busca deles |
| Cassandra, com muitas escritas | esta, depois de medir |
| Nada ainda | `pgvector`, ou um banco específico |

## Trade-offs

- **Quando você troca o modelo de IA,** todos os vetores precisam ser calculados de novo: deixe espaço para uma segunda coluna.
- **Vetores ocupam espaço:** 1.024 números são 4 KB por linha, vezes o número de cópias.

## Documentation Links

- [Apache Cassandra Documentation, Vector Search Overview](https://cassandra.apache.org/doc/latest/cassandra/vector-search/overview.html) - doc
- [Apache Cassandra Documentation, Vector Search Concepts](https://cassandra.apache.org/doc/latest/cassandra/vector-search/concepts.html) - doc
- [Apache Cassandra Documentation, Working with Vector Search](https://cassandra.apache.org/doc/latest/cassandra/vector-search/vector-search-working-with.html) - doc
- [Apache Cassandra Documentation, Vector Search Data Modeling](https://cassandra.apache.org/doc/latest/cassandra/vector-search/data-modeling.html) - doc
- [Apache Cassandra Documentation, Vector Search Quickstart](https://cassandra.apache.org/doc/latest/cassandra/getting-started/vector-search-quickstart.html) - doc
- [Apache Cassandra Documentation, CQL Data Types (VECTOR)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/types.html) - doc
- [Apache Cassandra Documentation, Storage-Attached Indexing (SAI) Overview](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/sai/sai-overview.html) - doc
- [Apache Cassandra Wiki, CEP-30: Approximate Nearest Neighbor (ANN) Vector Search via Storage-Attached Indexes](https://cwiki.apache.org/confluence/pages/viewpage.action?pageId=255069753) - doc
