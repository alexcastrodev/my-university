---
version: 1.1
updatedAt: 2026-12-24
title: "Migrando um Servidor PostgreSQL com Streaming Replication"
summary: Como levar o PostgreSQL para uma máquina nova parando menos de um segundo, e como voltar se algo der errado.
---
## Objective

Você precisa levar o banco para uma máquina nova. Copiar com `pg_dump` para a aplicação durante a cópia inteira. Com replicação, a cópia acontece com tudo funcionando, e a parada é só a da troca: no meu teste, **239 ms**. Esta lição tem a ordem completa e como voltar se algo der errado.

## Use Cases

- Trocar de máquina, de disco ou de provedor de nuvem.
- Aumentar um disco sem uma parada longa.
- Levar o banco para outro data center.

## Deep Dive

Rodei tudo com PostgreSQL 17, com 2 milhões de linhas.

```mermaid
sequenceDiagram
    participant A as Aplicação
    participant O as Antigo
    participant N as Novo

    O->>N: replicação contínua
    A->>A: para de escrever
    O->>O: desliga
    N->>N: pg_promote
    A->>N: conecta no novo
```

### Dias antes

1. Crie o servidor novo com a **mesma versão principal** e as mesmas extensões.
2. Copie com `pg_basebackup`, como em `postgresql-streaming-replication-hot-standby-and-slots`.
3. Compare as configurações: memória, `max_connections` e `pg_hba.conf`.
4. Verifique o sistema operacional. Se a versão da biblioteca de textos (glibc) mudou, a ordem das letras pode ter mudado, e os índices de texto precisam de um `reindex`. O PostgreSQL avisa com `collation version mismatch`.
5. Ensaie a troca em uma cópia.

### Na hora da troca

Primeiro, pare a aplicação, ou coloque-a em modo de leitura. Depois confira se não falta nada:

```sql
-- no antigo, com a aplicação parada
select pg_current_wal_lsn();

-- no novo: precisa ser igual ou maior
select pg_last_wal_replay_lsn();
```

Quando forem iguais:

```bash
pg_ctl -D /data -m fast stop                      # no antigo
psql -h new -c "select pg_promote()"              # no novo
```

Uma parada normal (`fast`) envia à réplica tudo o que falta antes de terminar. No meu teste, entre parar o antigo e o novo aceitar escritas, passaram 239 ms. Na vida real, a maior parte do tempo está em mudar o endereço na aplicação: use um nome de DNS com TTL curto, ou um proxy, preparado dias antes.

### Não deixe o antigo voltar sozinho

Depois da troca, iniciei o servidor antigo de novo. Ele subiu como se nada tivesse acontecido e **aceitou uma escrita**. Aquela linha se perdeu. Dois servidores aceitando escritas é a pior situação de uma migração.

Desabilite o serviço e bloqueie também a porta:

```bash
systemctl disable --now postgresql
```

### Como voltar

Enquanto você não apaga o antigo, há um caminho de volta. O `pg_rewind` o transforma em uma réplica do novo, copiando só o que mudou:

```bash
pg_rewind -D /data --source-server="host=new user=postgres dbname=postgres" -R
```

Levou 0,4 s, e precisa do `wal_log_hints = on` (ou de checksums) ligado **antes**. Depois dele, a linha escrita no servidor errado sumiu, como esperado.

### Depois

- Rode uma consulta nas telas principais e olhe o log.
- Confira se o backup e o monitoramento apontam para o novo.
- Apague os slots antigos.
- Guarde o servidor antigo desligado por alguns dias.

## Trade-offs

- **Não troca a versão principal.** Para isso, use a replicação lógica ou o `pg_upgrade`.
- **Entre arquiteturas diferentes, como x86 e ARM, não há garantia.** Use a replicação lógica.
- **Para um banco pequeno que pode parar por 10 minutos, o `pg_dump` é mais simples.**

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 3, "Minimizing Downtime", recipe "Managing system migrations", p. 118-121] - doc
- [PostgreSQL Documentation: pg_basebackup](https://www.postgresql.org/docs/current/app-pgbasebackup.html) - doc
- [PostgreSQL Documentation: The Cumulative Statistics System (pg_stat_replication)](https://www.postgresql.org/docs/current/monitoring-stats.html) - doc
- [PostgreSQL Documentation: Log-Shipping Standby Servers](https://www.postgresql.org/docs/current/warm-standby.html) - doc
