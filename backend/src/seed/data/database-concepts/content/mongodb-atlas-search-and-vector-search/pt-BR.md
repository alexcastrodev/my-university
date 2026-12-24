---
version: 1.1
updatedAt: 2026-12-24
title: "MongoDB Search e Vector Search: $search, $vectorSearch e Recuperação para RAG"
summary: Busca por palavras e por significado no MongoDB, e as respostas vazias que escondem um erro.
---
## Objective

O MongoDB pode procurar palavras com erros de digitação, e também por significado, usando vetores. Os dois têm um comportamento que confunde: se o índice não existe, ou está com o nome errado, a resposta é uma **lista vazia, sem erro**. Esta lição mostra as duas buscas, com resultados medidos.

## Use Cases

- Fazer uma boa busca em um site.
- Achar textos parecidos, mesmo com outras palavras.
- Dar os documentos certos a um modelo de IA (RAG).

## Deep Dive

Rodei tudo com a imagem local do Atlas (`mongodb/mongodb-atlas-local`), com MongoDB 8.3.

### Um processo separado

A busca não roda no próprio banco, mas em outro processo, o `mongot`, que copia os dados. Ele existe no Atlas, e também pode ser instalado nos seus servidores. Duas consequências:

- Um documento novo demora um pouco para aparecer. No meu, foi 0,9 segundo. Não use esta busca para "acabei de salvar, me mostre".
- É mais uma coisa usando memória e disco.

### Procurar palavras

```javascript
db.articles.createSearchIndex({
  name: "default",
  definition: { mappings: { dynamic: true }, analyzer: "lucene.portuguese" }
})

db.articles.aggregate([
  { $search: { text: { query: "configuracao", path: "title", fuzzy: { maxEdits: 1 } } } },
  { $limit: 10 },
  { $project: { title: 1, score: { $meta: "searchScore" } } }
])
```

| Busca | Índice de texto comum, em português | `$search` |
|---|---|---|
| `configuracao`, sem acentos | não acha | **acha** "Configuração" |
| `lisbos`, com erro | não acha | acha "Lisboa", com `fuzzy` |

### Procurar por significado

Um modelo de IA transforma cada texto em uma lista de números, o *embedding*. Textos parecidos têm listas próximas. Você grava essa lista no documento e cria o índice:

```javascript
db.articles.createSearchIndex("byMeaning", "vectorSearch", {
  fields: [
    { type: "vector", path: "embedding", numDimensions: 1024, similarity: "cosine" },
    { type: "filter", path: "language" }
  ]
})
```

```javascript
db.articles.aggregate([
  { $vectorSearch: {
      index: "byMeaning",
      path: "embedding",
      queryVector: vector,
      numCandidates: 200,
      limit: 10,
      filter: { language: "pt" }
  } }
])
```

O vetor da pergunta precisa vir do **mesmo modelo** que os dos documentos. Se você troca o modelo, recalcule todos.

### `numCandidates`: velocidade ou certeza

Comparar com todos seria lento, então a busca olha só alguns candidatos. Com 20.000 vetores, pedi 10 e comparei com a resposta certa:

| `numCandidates` | Certos |
|---|---|
| 10 | **66%** |
| 50 | 96% |
| 200 | 100% |

Comece com 20 vezes o `limit`. Para poucos documentos (até alguns milhares), use `exact: true`, que olha todos.

### Filtre dentro, e não depois

Pedi 10 resultados de uma categoria que tem 1% dos documentos:

| | Resultados |
|---|---|
| `filter` dentro do `$vectorSearch` | 10 |
| `$match` depois | **0** |

Depois, só os 10 já escolhidos são filtrados. O campo do filtro precisa estar no índice. É também assim que você garante que um usuário só veja **os próprios** documentos.

### Erros sem aviso

- Um índice com o nome errado: 0 resultados, sem erro.
- Um documento gravado com um vetor de outro tamanho: aceito, e nunca encontrado.

Depois de criar o índice, espere o `queryable` ser verdadeiro no `$listSearchIndexes`.

### As duas juntas

Códigos e nomes vão melhor com palavras; perguntas vão melhor com significado. O `$rankFusion` junta as duas listas em uma.

## Trade-offs

- **Os vetores precisam caber na memória.** 1 milhão de 1.024 números são cerca de 4 GB. A *quantization* reduz, com uma pequena perda.
- **Já usa PostgreSQL?** A extensão `pgvector` faz o mesmo.
- **O mais próximo nem sempre é bom.** Sempre há 10 resultados, mesmo que nenhum tenha a ver: use uma nota mínima.

## Documentation Links

- [MongoDB Documentation: MongoDB Search (formerly Atlas Search) Overview](https://www.mongodb.com/docs/search/): doc
- [MongoDB Documentation: MongoDB Vector Search Overview](https://www.mongodb.com/docs/vector-search/): doc
- [MongoDB Documentation: $vectorSearch Aggregation Stage](https://www.mongodb.com/docs/vector-search/query/aggregation-stages/vector-search-stage/): doc
- [MongoDB Documentation: $search Aggregation Stage](https://www.mongodb.com/docs/search/query/aggregation-stages/search/): doc
- [MongoDB Documentation: How to Index Fields for Vector Search](https://www.mongodb.com/docs/vector-search/index/vector-search-type/): doc
- [MongoDB Documentation: Retrieval-Augmented Generation (RAG) with MongoDB](https://www.mongodb.com/docs/vector-search/tutorials/rag/): doc
- [MongoDB Documentation: How to Perform Hybrid Search](https://www.mongodb.com/docs/vector-search/hybrid-search/hybrid-search-overview/): doc
- [MongoDB Documentation: Review Deployment Options for Vector Search](https://www.mongodb.com/docs/vector-search/deployment/deployment-options/): doc
- [MongoDB Documentation: MongoDB Search and Vector Search on Self-Managed Deployments](https://www.mongodb.com/docs/search/self-managed/current/): doc
- [MongoDB Documentation: Known Limitations for Self-Managed mongot](https://www.mongodb.com/docs/search/self-managed/current/limitations/): doc
- [MongoDB Documentation: Compatibility and Requirements for mongot](https://www.mongodb.com/docs/search/self-managed/current/deployment/compatibility-requirements/): doc
- [MongoDB Documentation: Vector Quantization](https://www.mongodb.com/docs/vector-search/about/vector-quantization/): doc
