---
version: 1.3
updatedAt: 2026-12-24
title: "Views e Queries Map/Reduce no CouchDB"
summary: Visões e Mango no CouchDB, e como conferir se a busca usa mesmo o índice.
---
## Objective

Criei um índice por `customer` e `total` no CouchDB, busquei só por `customer`, e ele leu os **50.000 documentos**. O índice estava lá, e não foi usado. Esta lição mostra as duas formas de buscar, visões e Mango, e como conferir se a busca usa o índice.

## Use Cases

- Somar vendas por país e por dia.
- Buscar por um campo que não é o `_id`.
- Descobrir por que uma busca está lenta.

## Deep Dive

Rodei tudo com CouchDB 3.5 e 50.000 pedidos.

### Mango: buscar por campos

```json
{
  "selector": { "customer": "c42" },
  "limit": 200,
  "execution_stats": true
}
```

Mande com `POST` para `/shop/_find`. Sem um índice, funciona, lê tudo e avisa: `No matching index found`. Crie um com `POST` em `/shop/_index`:

```json
{ "index": { "fields": ["customer"] }, "name": "by-customer" }
```

| Busca | Índice | Documentos lidos |
|---|---|---|
| `customer` | nenhum | 50.000 |
| `customer` | `[customer, total]` | **50.000** |
| `customer`, e `total` ≥ 0 | `[customer, total]` | 100 |
| `customer` | `[customer]` | 100 |
| `customer` com `$in` de dois valores | `[customer]` | **50.000** |
| `customer` com `$or` | `[customer]` | **50.000** |

Duas regras, diferentes de outros bancos:

- O índice só é usado se a busca cita **todos** os campos dele. Um documento sem `total` não está no índice, e o CouchDB não quer escondê-lo de você.
- `$in` e `$or` não o usam. Faça uma busca por valor.

Olhe o `total_docs_examined` na resposta, e use o `/_explain` antes da produção. E mais um: sem `limit`, só vêm 25.

### Visões: para somar

Uma visão é uma função em JavaScript gravada no banco:

```javascript
// _design/orders, visão "by_day"
function (doc) {
  if (doc.type === 'order') emit([doc.country, doc.day], doc.total);
}
// reduce: "_sum"
```

| Pedido | Devolve |
|---|---|
| `?group_level=1` | o total de cada país |
| `?group_level=2` | o total de cada país e dia |
| `?reduce=false&startkey=["PT","2026-12-20"]&endkey=["PT","2026-12-24"]` | os pedidos na faixa |

As chaves ficam em ordem, e por isso a parte mais geral vem primeiro. Use as funções prontas `_sum`, `_count` e `_stats`: são muito mais rápidas que uma em JavaScript.

### A primeira busca é a lenta

| Busca | Tempo |
|---|---|
| Primeira, cria o índice | 2.354 ms |
| Segunda | 4 ms |
| Depois de um documento novo | 7 ms |
| Depois de **mudar** a função | 2.267 ms |

O índice é atualizado quando alguém lê, e só com o que mudou. Mas mudar a função refaz tudo, e quem busca espera. Em um banco grande isso pode levar horas.

A saída: grave a visão nova em outro documento de desenho, faça uma busca para ela ser criada, e só então aponte a aplicação para ela.

### Erros em silêncio

Uma função que falha em um documento só o pula. A minha visão com erro devolveu zero linhas, sem nenhum aviso: a mensagem estava no log. Teste `if (doc.address)` antes de usar `doc.address.city`.

## Trade-offs

- **Não há `JOIN`,** nem uma busca não prevista que seja rápida. Se você precisa de relatórios, copie os dados para o PostgreSQL.
- **Cada visão ocupa disco,** e atrasa a atualização. Apague as que ninguém usa.

## Documentation Links

- [Luc Perkins, Eric Redmond, Jim R. Wilson, "Seven Databases in Seven Weeks", 2nd Edition (Pragmatic Bookshelf, 2018), Chapter 5, "CouchDB", Day 2: "Creating and Querying Views", p. 145-158](https://pragprog.com/titles/pwrdata/seven-databases-in-seven-weeks-second-edition/) - doc
- [Apache CouchDB Documentation, Views Introduction (map/reduce, emit, B-tree indexing)](https://docs.couchdb.org/en/stable/ddocs/views/intro.html) - doc
- [Apache CouchDB Documentation, View Functions Reference (built-in reducers: _sum, _count, _stats)](https://docs.couchdb.org/en/stable/ddocs/ddocs.html#view-functions) - doc
- [Apache CouchDB Documentation, /{db}/_find (Mango queries)](https://docs.couchdb.org/en/stable/api/database/find.html) - doc
- [CouchDB Blog, "Feature: Mango Query" (August 2016, CouchDB 2.0)](https://blog.couchdb.org/2016/08/03/feature-mango-query/) - doc
