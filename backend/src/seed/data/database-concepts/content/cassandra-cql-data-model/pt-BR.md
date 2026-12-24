---
version: 1.1
updatedAt: 2026-12-24
title: "A Linguagem de Query do Cassandra: Keyspaces, Partições, Colunas e Tipos CQL"
summary: Tabelas, chaves e escritas em CQL, e as diferenças que surpreendem quem vem do SQL.
---
## Objective

A linguagem do Cassandra, a CQL, parece SQL, e isso engana: um `INSERT` não confere se a linha existe, e um `UPDATE` a cria se não existir. Esta lição mostra a chave primária em duas partes, e as diferenças que causam erros em quem vem do SQL.

## Use Cases

- Criar a primeira tabela no Cassandra.
- Entender o erro sobre `ALLOW FILTERING`.
- Fazer dados vencerem sozinhos.

## Deep Dive

Rodei tudo com Cassandra 5.0 e 50.000 linhas.

### Uma tabela

```sql
CREATE KEYSPACE app
  WITH replication = {'class': 'NetworkTopologyStrategy', 'dc1': 3};

CREATE TABLE app.readings (
  sensor  text,
  at      timestamp,
  n       int,
  country text,
  temp    int,
  PRIMARY KEY ((sensor), at, n)
) WITH CLUSTERING ORDER BY (at DESC, n ASC);
```

Um *keyspace* é como um banco, e diz quantas cópias os dados têm. A chave primária tem duas partes:

| Parte | Aqui | Decide |
|---|---|---|
| Partition key | `sensor` | em quais nós os dados ficam |
| Clustering | `at`, `n` | a ordem dentro da partição |

As linhas de um sensor ficam juntas, já em ordem, da mais recente. Por isso isto é rápido:

```sql
SELECT at, temp FROM app.readings WHERE sensor = 's1' LIMIT 10;
```

### O que você pode pedir

| Busca | Resultado |
|---|---|
| Por `sensor` | funciona |
| Por `sensor` e uma faixa de `at` | funciona |
| Por `sensor` e `n`, sem `at` | erro: não dá para pular uma coluna |
| Por `country` | erro: pede `ALLOW FILTERING` |
| `ORDER BY temp` | erro: só pelas colunas da chave |

O `ALLOW FILTERING` faz o erro sumir, mas lê a tabela inteira. Aceite só junto com a partition key.

### `INSERT` e `UPDATE` são a mesma coisa

| Fiz | Resultado |
|---|---|
| `INSERT` em uma linha que existe, sem `country` | mudou o `temp`, e **manteve** o `country` antigo |
| `UPDATE` em uma linha que não existe | **criou** a linha |

Não há erro de chave repetida. Se você precisa de um, use `IF NOT EXISTS`, que é mais lento.

### A última data ganha

Cada valor guarda a hora em que foi escrito. Com dois valores, fica o de hora mais recente, e não o que chegou por último. Gravei 10 com uma data no futuro, e depois 20:

```sql
SELECT temp, writetime(temp) FROM app.readings WHERE sensor = 'clock';
```

Voltou **10**. Um servidor com o relógio adiantado causa isso: mantenha o NTP em todos.

### Dados que vencem

```sql
INSERT INTO app.readings (sensor, at, n, temp)
VALUES ('s1', toTimestamp(now()), 1, 21) USING TTL 86400;
```

Depois de 86.400 segundos ele não aparece mais, na hora certa. Para a tabela inteira: `WITH default_time_to_live = 86400`.

### Tipos que ajudam

- `timeuuid`: único, e em ordem de tempo. Bom para a coluna de clustering.
- `counter`: só soma e subtrai, em uma tabela própria.
- `list`, `set`, `map`: para poucos itens. São lidos inteiros.
- `vector<float, 3>`: para busca por significado.

## Trade-offs

- **A chave primária não muda.** Outra chave é outra tabela.
- **Gravar `null` é apagar:** cria uma marca que atrasa a leitura. Deixe a coluna de fora.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 4, "The Cassandra Query Language", p. 94-128](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, CQL Data Types](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/types.html) - doc
- [Apache Cassandra Documentation, CQL Data Definition (keyspaces, tables, primary keys)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/ddl.html) - doc
- [Apache Cassandra Documentation, CQL Data Manipulation (INSERT, UPDATE, DELETE, USING TTL and TIMESTAMP)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/dml.html) - doc
- [Apache Cassandra Documentation, CQL Functions (writetime, ttl, uuid, now, toTimestamp)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/functions.html) - doc
- [Apache Cassandra Documentation, Vector CQL Data Type](https://cassandra.apache.org/doc/latest/cassandra/reference/vector-data-type.html) - doc
