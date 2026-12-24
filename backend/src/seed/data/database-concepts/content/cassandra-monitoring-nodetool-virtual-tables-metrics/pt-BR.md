---
version: 1.1
updatedAt: 2026-12-24
title: "Monitoramento do Cassandra: nodetool, Tabelas Virtuais, JMX e Métricas"
summary: Quais números do Cassandra acompanhar, com o nodetool e com um SELECT comum.
---
## Objective

O Cassandra mostra muitos números, e poucos importam no dia a dia. Esta lição escolhe os que avisam de um problema antes do usuário, e mostra dois jeitos de lê-los: o comando `nodetool`, e tabelas que você lê com um `SELECT` comum.

## Use Cases

- Olhar um grupo lento, e saber por onde começar.
- Escolher os alertas.
- Achar uma partição grande demais.

## Deep Dive

Rodei tudo com Cassandra 5.0.

### Primeiro: estão todos vivos?

```bash
nodetool status
```

`UN` é bom. `DN` é um nó fora. Rode em mais de um: cada um mostra a visão **dele**, e se eles discordam, o problema é a rede.

### Os comandos de todo dia

| Pergunta | Comando |
|---|---|
| Uma fila está crescendo? | `nodetool tpstats` |
| A compactação está atrasada? | `nodetool compactionstats` |
| Como estão os tempos de uma tabela? | `nodetool tablehistograms app readings` |
| Tamanho, arquivos, marcas de exclusão | `nodetool tablestats app.readings` |
| Memória e cache | `nodetool info` |
| Tempos dos pedidos, com a rede | `nodetool proxyhistograms` |

No meu grupo pequeno, o último mostrou escritas de 0,5 ms e leituras de 0,8 ms em 50%, e 4,8 e 4,0 ms em 99%. Olhe sempre os 99%: a média esconde os pedidos lentos.

### Com um `SELECT`

As *virtual tables* mostram o mesmo, sem o `nodetool`:

```sql
SELECT name, active_tasks, pending_tasks, blocked_tasks
FROM system_views.thread_pools;

SELECT * FROM system_views.max_partition_size;

SELECT address, driver_name, driver_version, request_count
FROM system_views.clients;
```

A segunda acha partições grandes demais. A terceira diz quais aplicações estão conectadas, e com qual versão do driver: útil antes de uma atualização. São 43 tabelas dessas. Cada uma só fala do nó que respondeu.

### Os alertas

| Alerta | Por quê |
|---|---|
| Nó fora há mais de 5 minutos | depois de 3 horas, precisa de reparo |
| Disco acima de 50 a 60% | a compactação precisa de espaço |
| Compactações pendentes crescendo por uma hora | o disco não acompanha |
| Mensagens descartadas (`Dropped`) acima de zero | o nó está sobrecarregado |
| 99% da leitura acima do combinado | o usuário já sente |
| Pausas do coletor de lixo acima de 500 ms | os outros podem achar que ele morreu |
| Último reparo há mais de 7 dias | risco de dado apagado voltar |

Para gráficos, exponha as métricas ao Prometheus com um agente, como o JMX Exporter.

### Qual busca está lenta?

Para uma, ligue `TRACING ON` no `cqlsh`: mostra cada passo, em cada nó. Para todas, o `debug.log` registra as que passam de 500 ms. E o `system.log` avisa das que leem marcas de exclusão demais:

```text
Read 0 live rows and 3000 tombstone cells for query SELECT * FROM app.queue ...
(see tombstone_warn_threshold)
```

Um aviso assim aponta a tabela com exclusões demais. Procure `WARN` no log uma vez por semana.

## Trade-offs

- **O `tracing` pesa.** Em produção, ligue para poucos pedidos.
- **Os histogramas voltam a zero** ao reiniciar: guarde o histórico em outro lugar.

## Documentation Links

- [Jeff Carpenter and Eben Hewitt, "Cassandra: The Definitive Guide", Revised 3rd Edition (O'Reilly, 2022), Chapter 11, "Monitoring" ("Monitoring Cassandra with JMX" through "Logging")](https://www.oreilly.com/library/view/cassandra-the-definitive/9781492097143/) - doc
- [Apache Cassandra Documentation, nodetool](https://cassandra.apache.org/doc/latest/cassandra/managing/tools/nodetool/nodetool.html) - doc
- [Apache Cassandra Documentation, Virtual Tables](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/virtualtables.html) - doc
- [Apache Cassandra Documentation, Monitoring (metrics, JMX, Dropwizard)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/metrics.html) - doc
- [Apache Cassandra Documentation, logback.xml file and logging configuration](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_logback_xml_file.html) - doc
- [Apache Cassandra Blog, Announcing Apache Cassandra 5.0](https://cassandra.apache.org/_/blog/Apache-Cassandra-5.0-Announcement.html) - doc
