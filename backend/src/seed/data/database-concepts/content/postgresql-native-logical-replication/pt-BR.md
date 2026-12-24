---
version: 1.1
updatedAt: 2026-12-24
title: "Replicação Lógica Nativa: Publications e Subscriptions"
summary: Como enviar algumas tabelas para outro PostgreSQL, e quatro armadilhas que param a replicação sem avisar a aplicação.
---
## Objective

A replicação comum copia o servidor inteiro. A replicação lógica envia **linhas** das tabelas que você escolhe, mesmo para outra versão do PostgreSQL. Ela tem quatro armadilhas que só aparecem em produção, e esta lição provoca todas.

## Use Cases

- Trocar de versão principal com pouca parada.
- Enviar algumas tabelas para outro sistema.
- Juntar tabelas de vários bancos em um só.

## Deep Dive

Rodei tudo com PostgreSQL 17, com dois servidores.

```mermaid
flowchart LR
    A[(Origem)] -->|publication| S[slot]
    S -->|linhas alteradas| B[(Destino)]
    B -->|subscription| B
```

### Criar

A estrutura **não** é copiada. Leve-a primeiro:

```bash
pg_dump --schema-only -t orders -t customers "$SOURCE" | psql "$TARGET"
```

```sql
-- na origem (wal_level = logical)
create publication sales for table orders, customers;

-- no destino
create subscription sales
  connection 'host=source dbname=app user=replicator'
  publication sales;
```

As linhas que já existem são copiadas, e depois as mudanças começam a chegar.

### Armadilha 1: uma coluna nova para tudo

Acrescentei uma coluna na origem e inseri uma linha. O destino parou, com isto no log:

```text
ERROR:  logical replication target relation "public.orders" is missing replicated column: "note"
```

A aplicação na origem não percebe nada. Depois que criei a coluna no destino, ele continuou sozinho. A ordem: acrescente **primeiro no destino** e remova **primeiro na origem**.

### Armadilha 2: uma tabela sem chave primária

Um `insert` passou. O `update` deu erro, e na **origem**, ou seja, na sua aplicação:

```text
ERROR:  cannot update table "logs" because it does not have a replica identity and publishes updates
```

Crie uma chave primária antes de publicar a tabela.

### Armadilha 3: as sequências não vão

As linhas chegaram com o `id` delas, mas a sequência do destino continuou em 1. O primeiro `insert` lá deu `duplicate key value`. Ao trocar de servidor, ajuste-as:

```sql
select setval(pg_get_serial_sequence('orders', 'id'), (select max(id) from orders));
```

### Armadilha 4: um conflito para a fila

O destino aceita escritas. Inseri a linha 3000 lá, e depois a mesma na origem. A replicação passou a repetir o erro, e a linha 3001, que não tinha nenhum problema, **também não chegou**. Quando apaguei a linha do destino, as duas chegaram.

Dê à aplicação só permissão de leitura nas tabelas replicadas do destino.

### Vigie

```sql
-- no destino: parou com um erro?
select subname, apply_error_count, sync_error_count from pg_stat_subscription_stats;

-- na origem: quanto está esperando?
select slot_name, active,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn)) as waiting
from pg_replication_slots
where slot_type = 'logical';
```

Enquanto o destino está parado, o slot guarda tudo na origem e pode encher o disco dela.

## Trade-offs

- **Para um servidor pronto para assumir, use a replicação comum.** Ela copia tudo, inclusive a estrutura.
- **Transações grandes só chegam depois do commit,** por padrão, e podem atrasar a fila.
- **O PostgreSQL 18 registra os conflitos com mais detalhes,** mas ainda não os resolve sozinho.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 7, "PostgreSQL Replication", recipe "Copying a few tables with native logical replication", p. 332-336](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) - doc
- [PostgreSQL Documentation: Logical Replication](https://www.postgresql.org/docs/current/logical-replication.html) - doc
- [PostgreSQL Documentation: Logical Replication Restrictions](https://www.postgresql.org/docs/current/logical-replication-restrictions.html) - doc
- [PostgreSQL Documentation: Conflicts in Logical Replication](https://www.postgresql.org/docs/current/logical-replication-conflicts.html) - doc
- [PostgreSQL Documentation: CREATE PUBLICATION](https://www.postgresql.org/docs/current/sql-createpublication.html) - doc
- [PostgreSQL Documentation: CREATE SUBSCRIPTION](https://www.postgresql.org/docs/current/sql-createsubscription.html) - doc
- [PostgreSQL Documentation: pg_createsubscriber](https://www.postgresql.org/docs/current/app-pgcreatesubscriber.html) - doc
