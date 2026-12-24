---
version: 1.1
updatedAt: 2026-12-24
title: "Desarmando o Envenenamento de Cache: Aquecendo o Cache do PostgreSQL Depois de um Restart"
summary: Como fazer o PostgreSQL carregar a memória de novo depois de reiniciar, e quando isso faz diferença.
---
## Objective

Depois de reiniciar, a memória do PostgreSQL está vazia, e as primeiras consultas leem do disco. Em um banco grande, isso pode significar minutos de lentidão justamente quando todos voltam. Esta lição mostra como fazer o próprio PostgreSQL lembrar o que estava na memória e carregar de novo.

## Use Cases

- Reiniciar um banco grande sem um período lento.
- Preparar uma réplica antes de mandar tráfego para ela.
- Carregar uma tabela na memória antes de um relatório pesado.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### A forma automática

Uma linha na configuração, e uma reinicialização:

```ini
shared_preload_libraries = 'pg_prewarm'
```

Um processo salva a lista dos blocos que estão na memória, a cada 5 minutos e ao desligar, no arquivo `autoprewarm.blocks`. Ao iniciar, ele lê a lista e os carrega. O log depois da minha reinicialização:

```text
autoprewarm successfully prewarmed 24233 of 24233 previously-loaded blocks
```

O arquivo tinha 57 kB: ele guarda só os endereços, não os dados.

```mermaid
sequenceDiagram
    participant PG as PostgreSQL
    participant F as autoprewarm.blocks
    participant D as Disco

    PG->>F: salva a lista de blocos na memória
    Note over PG: reinicia, a memória está vazia
    PG->>F: lê a lista
    PG->>D: pede cada bloco
    D-->>PG: a memória está cheia de novo
```

### A forma manual

```sql
create extension pg_prewarm;
select pg_prewarm('orders');              -- a tabela
select pg_prewarm('orders_pkey');         -- um índice é carregado à parte
```

Ele carregou 22.784 blocos (178 MB) em **82 ms**, porque o sistema operacional ainda tinha o arquivo na memória dele. De um disco frio, leva o tempo de ler o arquivo.

### O que está na memória agora?

```sql
create extension pg_buffercache;

select c.relname, pg_size_pretty(count(*) * 8192) as in_memory
from pg_buffercache b
join pg_class c on b.relfilenode = pg_relation_filenode(c.oid)
where b.reldatabase = (select oid from pg_database where datname = current_database())
group by c.relname
order by count(*) desc
limit 10;
```

### Vale a pena?

Há duas camadas de memória: a do PostgreSQL e a do sistema operacional.

| O que reiniciou | Memória do PostgreSQL | Memória do sistema |
|---|---|---|
| só o PostgreSQL | vazia | **ainda cheia** |
| a máquina inteira, ou uma nova | vazia | vazia |

Reiniciei só o PostgreSQL. Uma consulta levou 24 ms na primeira vez e 17 ms na segunda. A diferença foi pequena, porque o sistema ainda tinha os dados. O ganho tende a ser grande quando a máquina é nova: uma troca de servidor, uma réplica recém-criada, um container em outro host.

### Olhe o plano

O `explain (analyze, buffers)` mostra de onde vieram os dados: `shared hit` veio da memória do PostgreSQL, e `read` veio de fora. Depois de aquecer, a mesma consulta passou de `read=5696` para `hit=6640`.

## Trade-offs

- **Carregar mais do que cabe só expulsa o que estava lá.** Não carregue uma tabela maior que o `shared_buffers`.
- **Durante a carga, o disco fica ocupado.** Em um banco muito grande, as primeiras consultas competem com ela.
- **Uma réplica aquece o que a réplica lê.** Se ela vira a principal, o tráfego é outro.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3ª edição (Packt, 2020): Capítulo 3, "Minimizing Downtime", receita "Defusing cache poisoning", p. 106-110: doc
- [PostgreSQL Documentation: pg_prewarm (including the autoprewarm background worker)](https://www.postgresql.org/docs/current/pgprewarm.html): doc
- [PostgreSQL Documentation: The Cumulative Statistics System (pg_stat_user_tables, pg_stat_user_indexes)](https://www.postgresql.org/docs/current/monitoring-stats.html): doc
- [pgFincore: GitHub repository and documentation](https://github.com/klando/pgfincore): doc
