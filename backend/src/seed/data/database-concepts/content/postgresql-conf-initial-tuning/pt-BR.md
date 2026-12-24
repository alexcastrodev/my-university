---
version: 1.1
updatedAt: 2026-12-24
title: "Configuração Inicial do PostgreSQL: Conexões, Memória, WAL e Custos do Planejador"
summary: As configurações que merecem uma mudança em um servidor PostgreSQL novo, com um valor inicial para cada uma, e por que mais memória nem sempre é mais rápido.
---
## Objective

O PostgreSQL vem configurado para iniciar em qualquer máquina, mesmo uma bem pequena. Em um servidor de verdade, cerca de dez configurações merecem uma mudança. Esta lição mostra quais são, um valor inicial para cada uma e por que "mais memória" nem sempre é mais rápido.

## Use Cases

- Configurar um servidor novo.
- Revisar um servidor que sempre usou os valores padrão.
- Escolher limites que protegem o banco da aplicação.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Um ponto de partida

```ini
# um servidor só para o banco, com 16 GB de memória e um SSD
shared_buffers = 4GB                # 25% da memória
effective_cache_size = 12GB         # 75%: só informa, não reserva
work_mem = 16MB                     # por operação, não por conexão
maintenance_work_mem = 1GB          # vacuum e create index
random_page_cost = 1.1              # o padrão 4 é para um disco giratório
max_wal_size = 4GB                  # menos checkpoints

# proteção
idle_in_transaction_session_timeout = 60s
lock_timeout = 10s

# para poder investigar depois
log_min_duration_statement = 500ms
log_lock_waits = on
shared_preload_libraries = 'pg_stat_statements'
```

Os padrões mostram por que a mudança é necessária: o `shared_buffers` é 128 MB, o `work_mem` é 4 MB, e as quatro configurações de proteção e de log vêm **desligadas**.

### O `work_mem` se multiplica

O valor é para cada operação de ordenação ou de hash. Uma consulta pode ter várias, e cada processo paralelo tem a sua. Com 100 conexões, 2 operações e 16 MB, podem ser 3,2 GB **além** do `shared_buffers`. Um valor muito grande faz o servidor ficar sem memória justamente na hora de maior uso.

E mais memória nem sempre é mais rápido. Ordenando 2 milhões de linhas:

| `work_mem` | Método | Tempo |
|---|---|---|
| 4 MB | em disco, 135 MB | **598 ms** |
| 400 MB | em memória, 205 MB | 700 ms |

Neste teste, com um disco rápido, ordenar em memória perdeu. Meça com as suas consultas. Se só um relatório precisa de mais, mude só nele:

```sql
begin;
set local work_mem = '256MB';
select ...;
commit;
```

### Poucas conexões

`max_connections = 100` basta para a maioria. Cada conexão é um processo do sistema operacional. Se a aplicação precisa de mais, coloque um pool na frente (veja `postgresql-connection-pooling-haproxy-pgbouncer`).

### O que não mudar

- **`fsync = off`:** mais rápido, e pode corromper o banco em uma queda de energia. Nunca em produção.
- **`autovacuum = off`:** as tabelas crescem sem parar (veja `postgresql-table-activity-and-bloat-stats`).

### Mude uma coisa por vez

Salve os números de antes, mude, espere um dia de uso normal e compare. Uma consulta ruim ou um índice que falta custa muito mais que qualquer uma dessas configurações.

## Trade-offs

- **Em um container, use o limite do container** nas contas, não a memória da máquina.
- **Algumas configurações pedem para reiniciar,** como o `shared_buffers` (veja `postgresql-pg-settings-context-and-scope`).
- **Em um serviço gerenciado, parte disso vem pronta.** Mesmo assim, confira as quatro configurações de proteção e de log.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3ª edição (Packt, 2020): Capítulo 3, "Minimizing Downtime", receita "Configuration: getting it right the first time", p. 91-96: doc
- [PostgreSQL Documentation: Server Configuration](https://www.postgresql.org/docs/current/runtime-config.html): doc
- [PostgreSQL Documentation: Write Ahead Log Configuration](https://www.postgresql.org/docs/current/runtime-config-wal.html): doc
- [PostgreSQL Documentation: pg_settings](https://www.postgresql.org/docs/current/view-pg-settings.html): doc
- [PGTune: configuration estimator](https://pgtune.leopard.in.ua/): doc
- [PostgreSQL Documentation: Replication settings (wal_keep_size, max_replication_slots, max_wal_senders)](https://www.postgresql.org/docs/current/runtime-config-replication.html): doc
- [EnterpriseDB: Why you should use connection pooling with max_connections](https://www.enterprisedb.com/postgres-tutorials/why-you-should-use-connection-pooling-when-setting-maxconnections-postgres): doc
