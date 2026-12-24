---
version: 1.1
updatedAt: 2026-12-24
title: "Ajuste de Performance: Cache, Throttling de Compaction e Configurações de JVM/GC"
summary: A ordem em que investigar um Cassandra lento, e as poucas configurações que vale mudar.
---
## Objective

Quando o Cassandra está lento, a tentação é mexer na memória do Java. Quase sempre a causa é outra: o desenho da tabela. Esta lição dá a ordem em que investigar, e as poucas configurações que valem mesmo a pena.

## Use Cases

- Investigar leituras lentas.
- Configurar a memória de um nó novo.
- Impedir que uma busca ruim derrube o grupo.

## Deep Dive

Rodei os exemplos com Cassandra 5.0.

### A ordem da investigação

1. **A busca.** Ela tem a partition key? Com `TRACING ON`, quantas linhas e marcas de exclusão ela leu?
2. **A partição.** É maior que 100 MB? Veja `system_views.max_partition_size`.
3. **A aplicação.** Usa comandos preparados? Limita os pedidos em paralelo?
4. **O disco e a compactação.** Há compactações esperando?
5. **A memória.** As pausas são longas?

Mude **uma** coisa por vez, em um nó, e compare com os outros.

Um exemplo real do passo 1: uma tabela usada como fila, sem nada dentro, precisou ler 3.000 marcas para responder "vazia". Nenhuma configuração resolve isso.

### Memória

| Memória da máquina | Heap |
|---|---|
| 16 GB | 8 GB |
| 32 GB | 8 a 16 GB |
| 64 GB ou mais | 16 a 31 GB |

- O mínimo e o máximo são iguais (`-Xms` e `-Xmx`).
- Não passe de 31 GB: acima disso, o Java usa endereços maiores, e perde parte do ganho.
- O resto não é desperdiçado: o sistema operacional usa para guardar os arquivos.

O coletor é o G1, com Java 11 ou 17. As pausas aparecem em `nodetool gcstats`; no meu teste, a maior foi de 54 ms. Acima de 500 ms, procure partições grandes antes de mexer no coletor.

Desligue o *swap* da máquina. Um nó lento por causa dele é pior que um parado.

### Cache

| Cache | Padrão | Uso |
|---|---|---|
| De chaves | ligado | deixe ligado. O meu evitou 64% das buscas no índice |
| De linhas | **desligado** | só para uma tabela pequena, muito lida e que quase nunca muda |

O cache de linhas parece bom, mas cada escrita na partição anula o que ele guardou.

### Compactação

```bash
nodetool setcompactionthroughput 128
```

Limita a velocidade, em MB por segundo (o padrão é 64), para não disputar com os pedidos. Se a fila só cresce e o disco ainda tem folga, aumente. Este comando vale até reiniciar; para sempre, mude o `cassandra.yaml`.

### Proteções

Limites que recusam a busca ruim antes que ela faça estrago. Vêm desligados:

```yaml
partition_keys_in_select_fail_threshold: 100
page_size_fail_threshold: 10000
secondary_indexes_per_table_fail_threshold: 5
allow_filtering_enabled: false
```

O último proíbe o `ALLOW FILTERING`. Nenhum deles vale para superusuários: teste com o usuário da aplicação. Ligue primeiro no ambiente de teste: o erro aparece para quem desenvolve, e não para o cliente.

## Trade-offs

- **Conselho da internet envelhece:** muito dele é para Java 8 e discos giratórios. Veja a versão antes de copiar.
- **Meça em um grupo igual ao de produção.** Em um notebook, com um nó, quase tudo parece rápido.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 13, "Performance Tuning" ("Caching" through "JVM Settings")](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, Hardware Choices (heap sizing and GC guidance)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/hardware.html) - doc
- [Apache Cassandra source, conf/jvm11-server.options (5.0 branch, G1GC enabled by default)](https://github.com/apache/cassandra/blob/cassandra-5.0/conf/jvm11-server.options) - doc
- [Apache Cassandra source, conf/jvm17-server.options (5.0 branch)](https://github.com/apache/cassandra/blob/cassandra-5.0/conf/jvm17-server.options) - doc
- [OpenJDK JEP 363, Remove the Concurrent Mark Sweep (CMS) Garbage Collector](https://openjdk.org/jeps/363) - doc
- [Apache Cassandra Documentation, nodetool compactionstats / setcompactionthroughput / setcompactionthreshold](https://cassandra.apache.org/doc/latest/cassandra/managing/tools/nodetool/compactionstats.html) - doc
