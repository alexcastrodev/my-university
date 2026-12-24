---
version: 1.1
updatedAt: 2026-12-24
title: "Monitoramento com Telegraf, InfluxDB e Grafana"
summary: Seis números que antecipam os problemas graves do PostgreSQL, com as consultas, os limites e a ligação com o Grafana.
---
## Objective

Um painel com 80 gráficos não avisa ninguém às 3 da manhã. Seis números do PostgreSQL antecipam a maioria dos problemas graves. Esta lição tem as consultas, o limite de cada alerta e como ligá-las ao Grafana.

## Use Cases

- Criar os primeiros alertas de um banco.
- Mandar uma consulta sua para o Grafana.
- Descobrir um problema antes que ele pare a aplicação.

## Deep Dive

Rodei as consultas com PostgreSQL 17.

### Os seis números

```sql
-- 1. conexões abertas, e o limite
select count(*) as open,
       count(*) filter (where state = 'idle in transaction') as forgotten,
       current_setting('max_connections')::int as maximum
from pg_stat_activity where backend_type = 'client backend';

-- 2. a transação aberta mais antiga, em segundos
select coalesce(max(extract(epoch from now() - xact_start)), 0)::int
from pg_stat_activity where backend_type = 'client backend';

-- 3. o atraso de cada réplica, em bytes
select application_name, pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn) as bytes
from pg_stat_replication;

-- 4. quanto cada slot está segurando no disco
select slot_name, active, pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn) as bytes
from pg_replication_slots;

-- 5. idade do id de transação mais antigo (o banco para perto de 2 bilhões)
select datname, age(datfrozenxid) from pg_database order by 2 desc limit 1;

-- 6. o backup está sendo enviado?
select failed_count, last_archived_time, last_failed_time from pg_stat_archiver;
```

| O quê | Avise quando | O que acontece se você ignora |
|---|---|---|
| Conexões | mais de 80% do limite | `too many clients already` |
| Transação mais antiga | mais de 10 minutos | as tabelas crescem sem parar |
| Atraso da réplica | mais de 100 MB por 5 minutos | leitura antiga, e perda em uma falha |
| Slot | mais de 10 GB, ou inativo | disco cheio |
| Idade dos ids | mais de 500 milhões | o banco recusa escritas |
| Backup | última falha depois do último sucesso | você descobre quando precisa dele |

Acrescente um do sistema: **disco livre**, com um aviso em 20%. É uma das causas mais comuns de um banco que para.

### Meça o atraso em bytes, não em tempo

Muitos guias usam `now() - pg_last_xact_replay_timestamp()` na réplica. No meu teste, com a réplica em dia e ninguém escrevendo, ele deu **8 segundos**, e continuava aumentando. Ele mede "há quanto tempo foi a última escrita", não o atraso.

### Um usuário só para isso

```sql
create role monitor login password '...';
grant pg_monitor to monitor;
alter role monitor set statement_timeout = '5s';
```

O `pg_monitor` vê as estatísticas, e não os dados das tabelas. O limite de tempo impede que o próprio monitoramento vire um problema.

### Ligue ao Grafana

```mermaid
flowchart LR
    PG[(PostgreSQL)] --> C[coletor] --> T[(séries de tempo)] --> G[Grafana] --> A[alerta]
```

| Coletor | Guarda em | Quando |
|---|---|---|
| Telegraf | InfluxDB | você já usa o InfluxDB |
| `postgres_exporter` | Prometheus | muito comum hoje, principalmente no Kubernetes |
| OpenTelemetry Collector | vários | você já envia traces com ele |

Os três funcionam. Escolha o que a sua empresa já tem. No Telegraf, uma consulta sua fica assim:

```toml
[[inputs.postgresql_extensible]]
  address = "host=10.0.0.10 user=monitor dbname=postgres"

  [[inputs.postgresql_extensible.query]]
    sqlquery = """
      select slot_name, active::int as active,
             pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn) as bytes
      from pg_replication_slots
    """
    tagvalue = "slot_name"
```

### Um bom alerta

- **Pede uma ação.** Se ninguém vai fazer nada, é um gráfico, não um alerta.
- **Espera.** "Acima de 80% por 5 minutos" evita acordar alguém por um pico.
- **Tem um link** para a página que diz o que fazer.
- **Olha também de fora:** um programa que faz um `select 1` a cada minuto descobre o que o banco não consegue contar quando está desligado.

## Trade-offs

- **Não rode consultas pesadas a cada 10 segundos.** O tamanho de todas as tabelas pode ser medido uma vez por hora.
- **Mantenha o monitoramento em outro servidor.** Se ele cai junto com o banco, não avisa ninguém.
- **Para "qual consulta está lenta?", os números não bastam:** use o `pg_stat_statements` (veja `postgresql-troubleshooting-activity-statements-and-locks`).

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 6, "Monitoring", recipes "Installing and configuring Telegraf", "Adding a custom PostgreSQL monitor to Telegraf", "Installing and configuring InfluxDB", "Installing and configuring Grafana", "Building a graph in Grafana", p. 249-268](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) - doc
- [Telegraf postgresql_extensible input plugin](https://github.com/influxdata/telegraf/tree/master/plugins/inputs/postgresql_extensible) - doc
- [InfluxDB Documentation](https://docs.influxdata.com/) - doc
- [Grafana Documentation](https://grafana.com/docs/) - doc
- [prometheus-community/postgres_exporter](https://github.com/prometheus-community/postgres_exporter) - doc
