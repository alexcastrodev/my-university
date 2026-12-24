---
version: 1.2
updatedAt: 2026-12-24
title: "Internos do Motor de Armazenamento do Cassandra: Memtables, SSTables, Compaction e Bloom Filters"
summary: Os arquivos do Cassandra, por que o disco cresce ao apagar e como escolher a compactação.
---
## Objective

O Cassandra nunca muda um arquivo: cada grupo de escritas vira um novo. A mesma linha pode estar em vários, e uma apagada continua no disco. A *compactação* põe ordem. No meu teste, ela reduziu três arquivos a um, e o espaço a um terço. Esta lição mostra os arquivos, e como escolher a estratégia.

## Use Cases

- Entender por que o disco cresceu depois de apagar.
- Escolher a compactação de uma tabela.
- Saber quanto disco livre deixar.

## Deep Dive

Rodei tudo com Cassandra 5.0.

### Da memória para o disco

```mermaid
flowchart LR
    M["Memtable<br/>em memória"] --> F1["Arquivo 1"]
    M --> F2["Arquivo 2"]
    M --> F3["Arquivo 3"]
    F1 --> C["Compactação"]
    F2 --> C
    F3 --> C
    C --> N["Um arquivo novo"]
```

Cada arquivo no disco, a *SSTable*, é ordenado e nunca muda. Ele vem com outros ao lado:

| Arquivo | Serve para |
|---|---|
| `Data.db` | as linhas, comprimidas |
| `Index.db` | onde cada partição começa |
| `Filter.db` | diz "esta partição com certeza não está aqui" |
| `SAI...` | os índices que você criou |

O filtro (*Bloom filter*) evita abrir arquivos à toa: para 100 partições, ocupou 416 bytes. Ele pode errar dizendo "talvez", e nunca dizendo "não".

A compressão vem ligada. A minha tabela ocupou 15% do tamanho original, porque os textos eram repetidos.

### Compactação

Gravei as mesmas 20.000 linhas três vezes:

| | Arquivos | Disco |
|---|---|---|
| Antes | 3 | 1,35 MB |
| Depois | 1 | 0,44 MB |

Ela junta os arquivos, guarda só o valor mais recente de cada coluna, e apaga os antigos. Enquanto trabalha, precisa de espaço para os dois: **deixe cerca de metade do disco livre** com a estratégia clássica.

### Apagar

Um `DELETE` acrescenta uma marca. Apaguei metade das 20.000 linhas:

| | Disco |
|---|---|
| Antes de apagar | 0,44 MB |
| Logo depois | **0,68 MB** |
| Depois da compactação | 0,24 MB |

O disco **cresceu** ao apagar. E a marca só sai depois do `gc_grace_seconds` (10 dias): reduzi a zero só para o teste. Em produção, isso pode trazer de volta dados apagados. Veja `cassandra-read-path-and-repair`.

### Qual estratégia?

| Estratégia | Para |
|---|---|
| `UnifiedCompactionStrategy` | a nova, da versão 5.0. Adapta-se a leitura ou a escrita. Boa para tabelas novas |
| `SizeTieredCompactionStrategy` | a padrão da configuração comum. Muitas escritas |
| `LeveledCompactionStrategy` | muitas leituras e atualizações. Usa mais o disco para gravar |
| `TimeWindowCompactionStrategy` | medidas por tempo, com TTL |

```sql
ALTER TABLE app.readings
  WITH compaction = {'class': 'UnifiedCompactionStrategy'};
```

A última guarda cada período no seu arquivo, e apaga **o arquivo inteiro** quando tudo nele venceu. Para isso, todos os dados precisam de TTL, e você não deve gravar em períodos antigos.

### Ver o estado

```bash
nodetool tablestats app.readings
nodetool compactionstats
```

Se as compactações pendentes só crescem, o disco não acompanha as escritas.

## Trade-offs

- **Não rode `nodetool compact` por hábito:** ele cria um arquivo enorme, que demora muito a ser juntado de novo.
- **É um desenho conhecido:** RocksDB, HBase e ScyllaDB funcionam do mesmo jeito (*LSM-tree*).

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 6, "The Cassandra Architecture" ("Memtables, SSTables, and Commit Logs" through "Storage Engine")](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, Storage Engine (commit log, memtables, SSTables)](https://cassandra.apache.org/doc/latest/cassandra/architecture/storage-engine.html) - doc
- [Apache Cassandra Documentation, Compaction](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/compaction/index.html) - doc
- [Apache Cassandra Blog, Apache Cassandra 5.0 Features: Unified Compaction Strategy](https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Features-Unified-Compaction-Strategy.html) - doc
- [Apache Cassandra Documentation, Bloom Filters](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/bloom_filters.html) - doc
- [Apache Cassandra Documentation, Compaction: Tombstones and gc_grace_seconds](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/compaction/tombstones.html) - doc
