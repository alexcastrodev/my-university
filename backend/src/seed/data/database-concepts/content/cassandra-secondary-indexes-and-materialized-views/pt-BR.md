---
version: 1.2
updatedAt: 2026-12-24
title: "Índices Secundários e Materialized Views: as Respostas Pré-SAI do Cassandra para Queries Fora da Partition Key"
summary: Quatro jeitos de responder uma segunda busca no Cassandra, e por que as visões vêm desligadas.
---
## Objective

Você precisa de uma segunda busca na mesma tabela. No Cassandra há quatro jeitos: outra tabela, o índice novo, o índice antigo e a visão materializada. A última parece perfeita, mas vem **desligada**, e o próprio Cassandra diz para não usar em produção. Esta lição compara os quatro.

## Use Cases

- Escolher como responder uma busca nova.
- Entender um sistema que já usa visões.
- Substituir um índice antigo.

## Deep Dive

Rodei tudo com Cassandra 5.0.

### Os quatro jeitos

| | Quem mantém igual | Em 2026 |
|---|---|---|
| Outra tabela | a sua aplicação | a mais segura, para as buscas principais |
| Índice SAI | o Cassandra | bom para buscas secundárias |
| Índice antigo | o Cassandra | evite em tabelas novas |
| Visão materializada | o Cassandra | experimental |

### Outra tabela

Duas escritas, em um `BATCH`. É mais código, mas você sabe o que acontece. Veja `cassandra-data-modeling-methodology`.

### O índice antigo

```sql
CREATE INDEX ON app.readings (country);
```

Sem o `USING 'sai'`, é este que você cria. Ele dá errado nos dois extremos: uma coluna com poucos valores diferentes (todos os "ativos") devolve metade da tabela; e uma com valores quase únicos (e-mail) pergunta a todos os nós para achar uma linha. Também não aceita faixas (`>`).

Escreva sempre `USING 'sai'`, se você está na versão 5.

### A visão materializada

Uma cópia da tabela, com outra chave, que o Cassandra atualiza sozinho:

```sql
CREATE MATERIALIZED VIEW app.readings_by_country AS
  SELECT country, sensor, at, n, temp FROM app.readings
  WHERE country IS NOT NULL AND sensor IS NOT NULL
    AND at IS NOT NULL AND n IS NOT NULL
  PRIMARY KEY ((country, sensor), at, n);
```

A primeira tentativa deu erro:

```text
Materialized views are disabled. Enable in cassandra.yaml to use.
```

Depois de ligar `materialized_views_enabled`, veio com um aviso:

```text
Materialized views are experimental and are not recommended for production use.
```

No teste, em um nó, funcionou: copiou 400.000 linhas em menos de 25 segundos, e quando mudei o país de uma linha, ela saiu de um lugar e apareceu no outro. Ela também não deixa gravar direto nela.

O problema está nas falhas: a visão pode ficar diferente da tabela, e não há um comando que confira e corrija isso. Você só descobre quando um cliente reclama. A saída é apagar e criar de novo.

Ela também encarece cada escrita: o Cassandra precisa ler o valor antigo antes.

### Se o sistema já usa visões

1. Compare, de tempos em tempos, uma amostra da visão com a tabela.
2. Faça reparos na tabela **e** na visão.
3. Para buscas novas, use outra tabela ou SAI.

## Trade-offs

- **Outra tabela pede uma carga dos dados antigos.** Escreva um programa que leia a primeira por faixas de token.
- **Muitas cópias multiplicam o disco:** três tabelas, com três cópias cada, são nove vezes os dados.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 7, "Extending Designs" (Secondary Indexes, SASI, Materialized Views)](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, When to Use an Index (legacy secondary indexes, 2i)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/2i/2i-when-to-use.html) - doc
- [Apache Cassandra Documentation, CQL Indexing Overview](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/indexing/2i/2i-overview.html) - doc
- [Apache Cassandra Documentation, CQL Materialized Views](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/mvs.html) - doc
- [Apache Cassandra Jira, CASSANDRA-9928 (Support multiple non-primary key columns in materialized view primary key)](https://issues.apache.org/jira/browse/CASSANDRA-9928) - doc
