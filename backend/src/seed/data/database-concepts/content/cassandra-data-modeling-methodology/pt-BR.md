---
version: 1.2
updatedAt: 2026-12-24
title: "Modelagem de Dados no Cassandra: Design Orientado a Query, Diagramas de Chebotko e Dimensionamento de Partição"
summary: Como desenhar tabelas do Cassandra em cinco passos: uma tabela por busca, com partições de bom tamanho.
---
## Objective

No Cassandra, cada busca tem a própria tabela. A mesma mensagem pode ser gravada duas vezes: uma por sala, outra por autor. Esta lição faz o desenho de um chat passo a passo, e mostra como calcular se uma partição vai ficar grande demais.

## Use Cases

- Desenhar as tabelas de uma aplicação nova.
- Revisar um desenho antes da produção.
- Dividir uma partição que cresce sem parar.

## Deep Dive

Rodei os exemplos com Cassandra 5.0.

### Passo 1: liste as buscas

| # | Busca | Ordem |
|---|---|---|
| 1 | As últimas mensagens de uma sala | da mais recente |
| 2 | As mensagens de um autor | da mais recente |

Sem esta lista, não continue: uma busca que aparece depois é uma tabela nova, e uma cópia dos dados antigos.

### Passo 2: uma tabela por busca

A partition key é o que vem depois do "de". As colunas de clustering são a ordem.

```sql
CREATE TABLE app.messages_by_room (
  room   text,
  day    date,
  id     timeuuid,
  author text,
  body   text,
  PRIMARY KEY ((room, day), id)
) WITH CLUSTERING ORDER BY (id DESC);

CREATE TABLE app.messages_by_author (
  author text,
  month  text,
  id     timeuuid,
  room   text,
  body   text,
  PRIMARY KEY ((author, month), id)
) WITH CLUSTERING ORDER BY (id DESC);
```

O nome diz qual busca ela responde. A mensagem está nas duas: disco é barato, e buscar em vários nós não é.

### Passo 3: calcule o tamanho da partição

Se a chave fosse só `room`, uma sala cresceria para sempre. Até 100 MB e 100.000 linhas é uma boa regra: além disso, a leitura e a compactação ficam lentas.

| Chave | Mensagens de 500 bytes, 50.000 por dia | Tamanho |
|---|---|---|
| `room` | 18 milhões em um ano | 9 GB: **ruim** |
| `(room, day)` | 50.000 | 25 MB: bom |

O `day` se chama *bucket*. O preço: para mostrar as últimas mensagens, a aplicação busca hoje, e, se forem poucas, ontem.

E o contrário: `(room, second)` criaria milhares de partições minúsculas, e cada tela faria muitas buscas.

### Passo 4: confira a partição quente

Se todas as escritas de um momento vão para uma chave, como `day` sozinho, um só grupo de nós trabalha, e os outros assistem. A partition key precisa de algo que varie muito ao mesmo tempo.

### Passo 5: mantenha as cópias iguais

```sql
BEGIN BATCH
  INSERT INTO app.messages_by_room (room, day, id, author, body)
  VALUES ('java', '2026-12-24', 50554d6e-29bb-11e5-b345-feff819cdc9f, 'ana', 'Hello');
  INSERT INTO app.messages_by_author (author, month, id, room, body)
  VALUES ('ana', '2026-12', 50554d6e-29bb-11e5-b345-feff819cdc9f, 'java', 'Hello');
APPLY BATCH;
```

O `BATCH` garante que todas serão feitas, mesmo se um nó cair no meio. Ele não deixa mais rápido: com muitas linhas de partições diferentes, é **mais lento**, e o Cassandra avisa a partir de 5 KB. Para carregar dados, mande as escritas separadas, em paralelo.

### Erros de quem vem do SQL

| Tentação | Por que não |
|---|---|
| Normalizar, e juntar na aplicação | uma busca vira 20 |
| Um índice para cada filtro | veja `cassandra-storage-attached-indexes` |
| Usar como fila: gravar, ler, apagar | milhares de marcas de exclusão para pular |
| Ordenar por qualquer coluna | a ordem é fixada ao criar a tabela |

## Trade-offs

- **Mudar um dado repetido é trabalho seu:** o nome do autor em um milhão de mensagens. Grave o identificador, se o nome muda.
- **Três ou quatro tabelas por assunto é comum.** Se você precisa de dez, a escolha do banco pode estar errada.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 5, "Data Modeling", p. 130-162](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, Data Modeling](https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/index.html) - doc
- [Apache Cassandra Documentation, Evaluating and Refining Data Models (partition size and disk size formulas)](https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/data-modeling_refining.html) - doc
- [Apache Cassandra Documentation, Defining Application Queries](https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/data-modeling_queries.html) - doc
- [Apache Cassandra Documentation, Cassandra Data Modeling Tools](https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/data-modeling_tools.html) - doc
- [Apache Cassandra Documentation, Partitions](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html#partitioning) - doc
- [Apache Cassandra Documentation, CREATE TABLE (primary keys, clustering order, static columns)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/ddl.html#create-table) - doc
- [Apache Cassandra Blog, Apache Cassandra 5.0 Features: Storage Attached Indexes](https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Features-Storage-Attached-Indexes.html) - doc
