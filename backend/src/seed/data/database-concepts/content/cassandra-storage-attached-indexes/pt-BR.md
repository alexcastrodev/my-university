---
version: 1.1
updatedAt: 2026-12-24
title: "Storage Attached Indexes: Consertando o Problema de Índice Secundário e Materialized View do Cassandra"
summary: O índice novo do Cassandra 5: quando ajuda, o que não aceita e quanto custa.
---
## Objective

Antes da versão 5, buscar por uma coluna fora da chave no Cassandra era quase sempre má ideia. O índice novo, o SAI, muda isso: a minha busca caiu de 329 para 17 ms. Mas ele não é de graça, nem funciona como o do SQL. Esta lição mostra quando usar.

## Use Cases

- Filtrar dentro de uma partição por outra coluna.
- Evitar mais uma tabela para uma busca rara.
- Buscar texto sem se importar com acentos.

## Deep Dive

Rodei tudo com Cassandra 5.0, um nó, e 400.000 linhas em 100 partições.

### Criar

```sql
CREATE INDEX readings_temp    ON app.readings (temp)    USING 'sai';
CREATE INDEX readings_country ON app.readings (country) USING 'sai';
```

| Busca | Tempo |
|---|---|
| Sem índice, com `ALLOW FILTERING` | 329 ms |
| Com SAI, na tabela inteira | 17 ms |
| Com SAI, **dentro de uma partição** | **7 ms** |

As três acharam 400 linhas.

### O que ele aceita

| | |
|---|---|
| `temp = 25`, `temp >= 28` | sim |
| `country = 'PT' AND temp = 25` | sim, junta os dois índices |
| `temp = 25 OR temp = 30` | erro: a CQL não tem `OR` |
| `country LIKE 'P%'` | erro |
| `ORDER BY` | erro, exceto por vetor |

### O cuidado: a quantos nós ele pergunta?

Cada nó indexa só os próprios dados. Se a busca inclui a partition key, vai aos nós daquela partição. Se não, precisa perguntar a **todos** os grupos de cópias. No meu teste havia um só nó, e por isso os 17 ms parecem bons. Com 30 nós, é muito mais trabalho por busca.

| Use SAI | Crie outra tabela |
|---|---|
| Junto com a partition key | A busca mais frequente do sistema |
| Uma busca rara, de administração | Uma busca por algo quase único, como o e-mail |
| Vários filtros opcionais | |

### Texto

```sql
CREATE INDEX people_name ON app.people (name) USING 'sai'
WITH OPTIONS = {'case_sensitive': 'false', 'normalize': 'true', 'ascii': 'true'};

SELECT * FROM app.people WHERE name = 'sao joao';
```

Achou `São João`. Ele compara o valor inteiro, e não uma palavra no meio: não substitui um buscador.

### O preço

Os arquivos dos dois índices ocuparam 5,8 MB dos 14 MB da tabela: 41%. E cada escrita os atualiza. Crie os que você usa, e não um por coluna.

A criação acontece em segundo plano. Uma busca logo em seguida deu o erro `INDEX_NOT_AVAILABLE`. Antes de usar, veja se está pronto:

```sql
SELECT index_name, is_queryable FROM system_views.sai_column_indexes;
```

## Trade-offs

- **Não substitui a modelagem:** é para as buscas secundárias. A principal continua com a própria tabela.
- **Antes da versão 5,** nada disso existe: o índice antigo é outro, e pior. Veja `cassandra-secondary-indexes-and-materialized-views`.

## Documentation Links

- [Apache Cassandra Documentation, Storage-Attached Indexing (SAI) Overview](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/sai/sai-overview.html) - doc
- [Apache Cassandra Documentation, Storage-Attached Indexing (SAI) Concepts](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/sai/sai-concepts.html) - doc
- [Apache Cassandra Documentation, Storage-Attached Indexing (SAI) Quickstart](https://cassandra.apache.org/doc/latest/cassandra/getting-started/sai-quickstart.html) - doc
- [Apache Cassandra Documentation, SAI FAQ](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/sai/sai-faq.html) - doc
- [Apache Cassandra Documentation, When to Use an Index (legacy secondary indexes, 2i)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/2i/2i-when-to-use.html) - doc
- [Apache Cassandra Documentation, Vector Search Quickstart](https://cassandra.apache.org/doc/latest/cassandra/getting-started/vector-search-quickstart.html) - doc
- [Apache Cassandra Blog, Apache Cassandra 5.0 Features: Storage Attached Indexes](https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Features-Storage-Attached-Indexes.html) - doc
