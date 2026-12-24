---
version: 1.1
updatedAt: 2026-12-24
title: "Streaming Replication, Hot Standby e Replication Slots"
summary: Como criar uma réplica do PostgreSQL, o que o commit garante de verdade e o slot que pode encher o disco do principal.
---
## Objective

Uma réplica é uma cópia do servidor que recebe cada mudança na hora. Ela serve para leitura e para assumir quando o principal falha. Esta lição cria uma, mostra o que a confirmação do commit garante de verdade e o slot que pode encher o disco do principal.

## Use Cases

- Ter um servidor pronto para assumir.
- Tirar os relatórios do principal.
- Decidir entre replicação síncrona e assíncrona.

## Deep Dive

Rodei tudo com PostgreSQL 17, com dois servidores.

```mermaid
sequenceDiagram
    participant A as Aplicação
    participant P as Principal
    participant R as Réplica

    A->>P: commit
    P-->>A: ok
    P->>R: envia o WAL
    R->>R: aplica as mudanças
```

### Criar

No principal, crie um usuário com permissão de replicação e libere o endereço no `pg_hba.conf`. Na réplica, um comando:

```bash
pg_basebackup -h primary -U replicator -D /var/lib/postgresql/data \
  -R -X stream -C -S replica1 --checkpoint=fast
```

O `-R` escreve as configurações de conexão e cria o arquivo `standby.signal`, que faz o servidor iniciar como réplica. O `-C -S` cria o slot.

Não esqueça o `--checkpoint=fast`. Sem ele, a minha cópia de um banco minúsculo esperou **mais de 4 minutos** antes de começar, porque espera um checkpoint tranquilo.

### Veja o atraso

```sql
select application_name, state, sync_state,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn)) as behind,
       replay_lag
from pg_stat_replication;
```

Na mesma rede, com 16 conexões escrevendo, o atraso foi de 0,06 a 3,6 ms. Mesmo assim, quem salva e lê logo depois na réplica pode não achar o dado. Leia do principal o que o usuário acabou de mudar.

### O que o commit garante?

Por padrão, o principal responde antes de a réplica receber. Se ele queima nesse instante, os últimos commits se perdem. Com `synchronous_standby_names`, ele espera:

| | Commits por segundo | Se a réplica para |
|---|---|---|
| Assíncrona | 13.804 | o principal continua |
| Síncrona | 9.076 | os commits **param**, esperando |

Com a única réplica síncrona parada, o meu `insert` ficou preso. Por isso, use pelo menos duas réplicas e `any 1 (r1, r2)`: basta uma responder.

### O slot pode encher o disco

O slot faz o principal guardar tudo o que a réplica ainda não recebeu. Com a réplica desligada, 4,5 milhões de linhas novas acumularam **608 MB**, e isso não para. Quando o disco enche, o principal também cai. Coloque um limite:

```ini
max_slot_wal_keep_size = 50GB
```

Com o limite estourado, o slot virou `lost`, o disco voltou a 97 MB, e a réplica respondeu `requested WAL segment ... has already been removed`. Ela precisa ser criada de novo. É melhor perder uma réplica que o principal. Crie um alerta em `pg_replication_slots` e apague os slots de réplicas que não existem mais.

### Uma consulta longa na réplica pode ser cancelada

Enquanto um relatório rodava, um `vacuum` no principal removeu linhas que ele ainda podia ver:

```text
ERROR:  canceling statement due to conflict with recovery
```

Duas saídas: aumentar o `max_standby_streaming_delay` em uma réplica só para relatórios, que vai ficar mais atrasada; ou ligar o `hot_standby_feedback`, que faz o principal guardar as linhas antigas e crescer mais.

## Trade-offs

- **Uma réplica não é um backup.** Um `delete` sem `where` chega lá em milissegundos (veja `postgresql-backup-barman-and-pgbackrest`).
- **Ela copia o servidor inteiro,** na mesma versão principal. Para algumas tabelas, ou entre versões, use a replicação lógica.
- **Promover é manual** sem uma ferramenta a mais (veja `postgresql-ha-automation-with-patroni`).

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 7, "PostgreSQL Replication", recipes "Deciding what to copy", "Securing the WAL stream", "Setting up a hot standby", "Upgrading to asynchronous replication", "Bulletproofing with synchronous replication", "Faking replication with pg_receivewal", p. 282-307](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) - doc
- [PostgreSQL Documentation: Log-Shipping Standby Servers](https://www.postgresql.org/docs/current/warm-standby.html) - doc
- [PostgreSQL Documentation: Hot Standby](https://www.postgresql.org/docs/current/hot-standby.html) - doc
- [PostgreSQL Documentation: Replication (runtime configuration)](https://www.postgresql.org/docs/current/runtime-config-replication.html) - doc
- [PostgreSQL Documentation: Write Ahead Log (runtime configuration)](https://www.postgresql.org/docs/current/runtime-config-wal.html) - doc
- [PostgreSQL Documentation: pg_basebackup](https://www.postgresql.org/docs/current/app-pgbasebackup.html) - doc
- [PostgreSQL Documentation: pg_receivewal](https://www.postgresql.org/docs/current/app-pgreceivewal.html) - doc
- [PostgreSQL Documentation: The Cumulative Statistics System (pg_stat_replication, pg_stat_wal_receiver)](https://www.postgresql.org/docs/current/monitoring-stats.html) - doc
