---
version: 1.1
updatedAt: 2026-12-24
title: "Encontrando Suas Tabelas Mais Movimentadas: Estatísticas de Atividade e Bloat no PostgreSQL"
summary: Por que uma tabela cresce sem receber dados, como ver e limpar o desperdício e como achar índices que ninguém usa.
---
## Objective

Uma tabela com 500.000 linhas foi de 67 MB para 269 MB sem receber uma única linha nova. No PostgreSQL, atualizar cria uma cópia nova da linha, e a antiga continua ocupando espaço. Esta lição mostra como ver esse desperdício, como limpá-lo e por que o arquivo não diminui.

## Use Cases

- Descobrir por que uma tabela cresce sem receber dados.
- Decidir se o `autovacuum` precisa de um ajuste.
- Achar índices que ninguém usa.

## Deep Dive

Rodei tudo com PostgreSQL 17. Desliguei o `autovacuum` nesta tabela para ver o efeito.

### O desperdício

Atualizei todas as linhas 3 vezes:

| | Antes | Depois |
|---|---|---|
| Tabela | 67 MB | **269 MB** |
| Índice | 11 MB | 21 MB |
| `select count(*)` | 16 ms | 80 ms |

### Veja

```sql
select relname,
       pg_size_pretty(pg_total_relation_size(relid)) as size,
       n_live_tup, n_dead_tup,
       last_autovacuum
from pg_stat_user_tables
order by n_dead_tup desc
limit 10;
```

Ele mostrou 500.000 vivas e 1.500.000 mortas. É uma estimativa, e é barata. Para uma medida exata, use o `pgstattuple`, que lê a tabela inteira:

```sql
create extension pgstattuple;
select tuple_percent, dead_tuple_percent, free_percent from pgstattuple('orders');
-- 23.54 | 0 | 72.75
```

Olhe também o `free_percent`: as linhas mortas já tinham sido removidas dentro das páginas, e o que sobrou foi **73% de espaço vazio**.

### Limpe

| Comando | Tamanho depois | Bloqueia a tabela? |
|---|---|---|
| `vacuum` | 270 MB, com o espaço livre para reuso | não |
| `vacuum full` | **67 MB** | **sim**, até a leitura |

Depois do `vacuum` comum, atualizei tudo de novo e a tabela continuou em 270 MB: o espaço foi reaproveitado. Esse é o estado normal. O `vacuum full` é só para uma tabela que não vai crescer de novo. A extensão `pg_repack` faz o mesmo, bloqueando por muito pouco tempo.

### Quando o `vacuum` não limpa

Deixei uma transação aberta em outra conexão e rodei o `vacuum`:

```text
tuples: 0 removed, 1000000 remain, 500000 are dead but not yet removable
```

Ele não pôde remover nada, porque aquela transação ainda poderia precisar das linhas antigas. Uma transação esquecida, ou um slot de replicação abandonado, faz **todas** as tabelas crescerem. Veja a mais antiga:

```sql
select pid, state, age(now(), xact_start) as open_for, left(query, 60)
from pg_stat_activity
where xact_start is not null
order by xact_start
limit 5;
```

### Ajuste para uma tabela grande

Por padrão, o `autovacuum` age quando 20% da tabela está morta. Em 100 milhões de linhas, são 20 milhões. Reduza só nessa tabela:

```sql
alter table events set (autovacuum_vacuum_scale_factor = 0.02);
```

### Índices que ninguém usa

```sql
select indexrelname, idx_scan, last_idx_scan,
       pg_size_pretty(pg_relation_size(indexrelid)) as size
from pg_stat_user_indexes
order by idx_scan, pg_relation_size(indexrelid) desc;
```

Cada índice deixa as escritas mais lentas. Antes de apagar um com zero usos, confira também as réplicas, que têm a própria contagem, e se ele garante uma regra `unique`.

Uma atualização que não muda uma coluna indexada, com espaço livre na página, não mexe nos índices. Com `fillfactor = 70`, 8.691 de 10.000 atualizações usaram esse caminho. Depois que criei um índice na coluna alterada: **zero**.

## Trade-offs

- **Um pouco de desperdício é normal e saudável.** Preocupe-se quando passar da metade da tabela.
- **Para apagar dados antigos por data, use partições:** remover uma não deixa desperdício.
- **Nunca desligue o `autovacuum`.** Se ele incomoda, costuma ser porque roda pouco.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 3, "Minimizing Downtime", recipe "Identifying important tables", p. 100-105] - doc
- [PostgreSQL Documentation: The Cumulative Statistics System (pg_stat_user_tables, pg_stat_reset)](https://www.postgresql.org/docs/current/monitoring-stats.html) - doc
- [PostgreSQL Documentation: pgstattuple](https://www.postgresql.org/docs/current/pgstattuple.html) - doc
- [PostgreSQL 16 Release Notes: last_seq_scan/last_idx_scan added to pg_stat_*_tables](https://www.postgresql.org/docs/16/release-16.html) - doc
