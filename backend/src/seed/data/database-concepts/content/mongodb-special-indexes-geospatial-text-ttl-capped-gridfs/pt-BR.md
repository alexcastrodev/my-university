---
version: 1.1
updatedAt: 2026-12-24
title: "Índices Especiais do MongoDB: Geoespaciais, Texto, TTL, Capped Collections e GridFS"
summary: Índices que apagam sozinhos, buscam no mapa e procuram palavras, e como cada um falha em silêncio.
---
## Objective

O MongoDB tem índices que fazem mais que acelerar: um apaga documentos velhos sozinho, outro acha o que está perto no mapa, outro procura palavras. Cada um tem um erro que não avisa. Esta lição mostra como usar, e o que acontece quando dão errado.

## Use Cases

- Apagar sessões e códigos vencidos.
- Achar as lojas mais próximas.
- Fazer uma busca simples de texto.

## Deep Dive

Rodei tudo com MongoDB 8.3.

### TTL: apagar sozinho

```javascript
db.sessions.createIndex({ createdAt: 1 }, { expireAfterSeconds: 3600 })
```

Apaga uma hora depois de `createdAt`. Dois cuidados:

- **Não é na hora.** A limpeza passa de tempos em tempos (por padrão, a cada 60 segundos). No meu teste, um documento com prazo de 1 segundo durou mais 14 segundos. Se o documento vencido não pode ser usado, confira a data também na leitura.
- **Só `Date` conta.** Um documento com a data em texto, e outro sem o campo, **nunca foram apagados**, e não houve erro.

Para vencer em um momento certo, grave a data final no campo e use `expireAfterSeconds: 0`.

### Mapa

```javascript
db.stores.createIndex({ location: "2dsphere" })
db.stores.insertOne({ name: "Porto", location: { type: "Point", coordinates: [-8.61, 41.15] } })

db.stores.aggregate([
  { $geoNear: {
      near: { type: "Point", coordinates: [-8.42, 41.55] },
      distanceField: "meters",
      maxDistance: 50000
  } }
])
```

Traz do mais perto para o mais longe, com a distância em metros. De Braga ao Porto, deu 47 km.

A ordem é **longitude, latitude**, o contrário do que os mapas mostram. Com elas trocadas, a minha busca respondeu uma lista vazia, sem erro. Ele só reclama se o número é impossível, como uma latitude de -120.

### Palavras

```javascript
db.articles.createIndex({ title: "text", body: "text" }, { default_language: "portuguese" })
db.articles.find({ $text: { $search: "corrida lisboa" } })
```

| Busca | Resultado |
|---|---|
| `correram` | também acha "Corrida" e "corredores" |
| `lisboa banco` | documentos com uma **ou** a outra |
| `"rua em lisboa"`, entre aspas | a frase exata |
| `config` | **não acha** "Configuração": só palavras inteiras |
| `configuracao`, sem acentos | **não achou** "Configuração" |

Cada coleção só pode ter um índice de texto, mas ele pode cobrir vários campos. Para busca enquanto digita, erros de digitação e boa ordenação, use o MongoDB Search, o Elasticsearch ou o Meilisearch.

### Uma coleção de tamanho fixo

```javascript
db.createCollection("lastEvents", { capped: true, size: 1048576, max: 1000 })
```

Quando enche, os mais antigos saem: com `max: 3`, de cinco inserções ficaram as três últimas. Em geral, um TTL é mais flexível.

### Arquivos

O GridFS divide um arquivo maior que 16 MB em pedaços de 255 KB. Hoje, para fotos e vídeos, o mais comum é um armazenamento de arquivos como o S3, com só o endereço no MongoDB: é mais barato e não aumenta o backup.

## Trade-offs

- **Um TTL pode apagar muito de uma vez.** Ao criar um em uma coleção grande e antiga, a limpeza disputa com a aplicação.
- **Uma busca por palavras não é uma busca por significado.** Para isso, veja `mongodb-atlas-search-and-vector-search`.

## Documentation Links

- [Shannon Bradshaw, Eoin Brazil e Kristina Chodorow, "MongoDB: The Definitive Guide", 3ª edição (O'Reilly, 2020): Capítulo 6, "Special Index and Collection Types", p. 133-159](https://www.oreilly.com/library/view/mongodb-the-definitive/9781491954454/): doc
- [MongoDB Documentation: Geospatial Indexes](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-geospatial/): doc
- [MongoDB Documentation: Geospatial Queries](https://www.mongodb.com/docs/manual/geospatial-queries/): doc
- [MongoDB Documentation: Text Indexes](https://www.mongodb.com/docs/manual/core/index-text/): doc
- [MongoDB Documentation: TTL Indexes](https://www.mongodb.com/docs/manual/core/index-ttl/): doc
- [MongoDB Documentation: Capped Collections](https://www.mongodb.com/docs/manual/core/capped-collections/): doc
- [MongoDB Documentation: GridFS](https://www.mongodb.com/docs/manual/core/gridfs/): doc
- [MongoDB Documentation: MongoDB Search Overview](https://www.mongodb.com/docs/search/): doc
