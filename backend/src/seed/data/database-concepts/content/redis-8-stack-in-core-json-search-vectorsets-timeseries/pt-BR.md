---
version: 1.1
updatedAt: 2026-12-24
title: "Redis 8: JSON, Search, Vector Sets e Time Series no Core"
summary: JSON, busca, vetores, séries de tempo e filtros de Bloom que já vêm no Redis 8, e quando preferir outro banco.
---
## Objective

Desde a versão 8, o Redis vem com JSON, busca, vetores, séries de tempo e filtros de Bloom, sem instalar nada. Esta lição roda um exemplo de cada um e ajuda a decidir quando eles substituem outro banco, e quando não.

## Use Cases

- Buscar produtos por texto, preço e categoria.
- Achar itens parecidos com vetores.
- Descartar com 1,4 MB o que com certeza não existe entre 1 milhão.

## Deep Dive

Rodei tudo com Redis 8.12, com a imagem oficial e nenhum módulo.

### JSON e busca

```text
JSON.SET product:1 $ '{"name":"Mechanical keyboard","price":90,"tags":["usb"]}'
JSON.NUMINCRBY product:1 $.price 5
FT.CREATE products ON JSON PREFIX 1 product: SCHEMA
  $.name AS name TEXT $.price AS price NUMERIC $.tags[*] AS tags TAG
FT.SEARCH products 'keyboard'
FT.SEARCH products '@price:[0 50] @tags:{usb}'
```

O índice se atualiza sozinho a cada `JSON.SET` com uma chave que começa com `product:`. A primeira busca acha pela palavra, e a segunda combina uma faixa de preço com uma etiqueta.

**Erros de digitação não acham nada por padrão:** `keybord` devolveu 0. Com `%keybord%`, que aceita uma letra de diferença, devolveu 1.

### Vetores

Um vetor é uma lista de números que representa o significado de um texto ou imagem. Significados parecidos ficam perto:

```text
VADD animals VALUES 3 1 0 0 cat
VADD animals VALUES 3 0.9 0.1 0 feline
VADD animals VALUES 3 0 0 1 car
VSIM animals VALUES 3 1 0 0 COUNT 2 WITHSCORES
```

Ele respondeu `cat` (0,99999) e `feline` (0,997), e não `car`. Na vida real, os números vêm de um modelo de IA, e são centenas. A busca é aproximada: é rápida e pode pular um bom resultado.

### Séries de tempo

```text
TS.CREATE temp:room1 RETENTION 86400000
TS.ADD temp:room1 * 21.5
TS.ADD temp:room1 * 22.5
TS.RANGE temp:room1 - + AGGREGATION avg 60000
```

Respondeu 22, a média do minuto. O `RETENTION` apaga sozinho o que tem mais de um dia.

### Filtro de Bloom: "com certeza não"

```text
BF.RESERVE emails 0.01 1000000
BF.ADD emails ana@example.com
BF.EXISTS emails bia@example.com
```

Ele responde "com certeza não existe" ou "**talvez** exista". Coloquei 1 milhão de itens, e ele ocupou **1,4 MB**. De 100.000 que não existiam, ele disse "talvez" para 507 (0,5%). Esses vão ao banco para ter certeza, e os outros não precisam.

Ele nunca diz "não" para algo que foi colocado, e não permite remover.

### Quando usar, e quando não

| Você precisa de | Redis 8 | Outro |
|---|---|---|
| Busca em dados que já estão no Redis | bom | |
| Busca em dados que estão no PostgreSQL | | a busca dele, ou o `pgvector`, sem copiar |
| Busca grande, com muitos idiomas | | Elasticsearch ou OpenSearch |
| Séries de tempo de alguns dias | bom | Prometheus ou TimescaleDB para meses |

Tudo fica **na memória**, inclusive os índices. É muito rápido, e também caro por GB.

## Trade-offs

- **Duas cópias do mesmo dado saem de sincronia.** Se a verdade está em outro banco, planeje como refazer a do Redis.
- **O Valkey não tem isso na imagem básica** (veja `redis-licensing-history-and-the-valkey-fork`). Usar esses comandos dificulta trocar.
- **Um índice deixa cada escrita mais cara.** Indexe só os campos em que você busca.

## Documentation Links

- [Redis Documentation: JSON](https://redis.io/docs/latest/develop/data-types/json/) - doc
- [Redis Documentation: Redis Query Engine (RediSearch)](https://redis.io/docs/latest/develop/ai/search-and-query/) - doc
- [Redis Documentation: FT.CREATE](https://redis.io/docs/latest/commands/ft.create/) - doc
- [Redis Documentation: FT.SEARCH](https://redis.io/docs/latest/commands/ft.search/) - doc
- [Redis Documentation: Vector sets](https://redis.io/docs/latest/develop/data-types/vector-sets/) - doc
- [Redis Documentation: Time series](https://redis.io/docs/latest/develop/data-types/timeseries/) - doc
- [Redis Documentation: Bloom filter](https://redis.io/docs/latest/develop/data-types/probabilistic/bloom-filter/) - doc
- [Redis Documentation: Cuckoo filter](https://redis.io/docs/latest/develop/data-types/probabilistic/cuckoo-filter/) - doc
- [Redis Documentation: Count-min sketch](https://redis.io/docs/latest/develop/data-types/probabilistic/count-min-sketch/) - doc
- [Redis Documentation: Top-K](https://redis.io/docs/latest/develop/data-types/probabilistic/top-k/) - doc
- [Redis Documentation: t-digest](https://redis.io/docs/latest/develop/data-types/probabilistic/t-digest/) - doc
- [Redis Blog: Redis 8 is now GA, loaded with new features and more than 30 performance improvements](https://redis.io/blog/redis-8-ga/) - doc
- [Redis Blog: Redis is now available under the AGPLv3 open source license](https://redis.io/blog/agplv3/) - doc
- [Redis Open Source 8.0 release notes](https://redis.io/docs/latest/operate/oss_and_stack/stack-with-enterprise/release-notes/redisce/redisos-8.0-release-notes/) - doc
