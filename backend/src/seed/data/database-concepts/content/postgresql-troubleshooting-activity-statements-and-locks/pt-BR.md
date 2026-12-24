---
version: 1.1
updatedAt: 2026-12-24
title: "Troubleshooting com pg_stat_activity, pg_stat_statements e Locks"
summary: Três consultas prontas para investigar um PostgreSQL lento: o que roda agora, quem bloqueia quem e o que gasta mais.
---
## Objective

"O banco está lento." Três perguntas resolvem a maioria dos casos: o que está rodando **agora**, quem está esperando por quem, e qual consulta gasta mais tempo **ao longo do dia**. Esta lição tem uma consulta pronta para cada uma e uma ordem para investigar.

## Use Cases

- Investigar uma lentidão que está acontecendo agora.
- Descobrir qual consulta otimizar primeiro.
- Dar acesso para alguém ver a atividade sem ser administrador.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### 1. O que está rodando agora?

```sql
select pid, state, wait_event_type, wait_event,
       age(now(), query_start) as running_for,
       left(query, 80) as query
from pg_stat_activity
where state <> 'idle' and pid <> pg_backend_pid()
order by query_start;
```

O `wait_event_type` diz o que ela espera:

| Valor | Significado |
|---|---|
| vazio | usando o processador |
| `IO` | lendo ou escrevendo no disco |
| `Lock` | esperando outra transação |
| `Client` | esperando a aplicação |

`Client` com `idle in transaction` é a aplicação que abriu uma transação e parou.

### 2. Quem está esperando por quem?

```sql
select w.pid as waiting, left(w.query, 50) as waiting_query,
       b.pid as blocking, b.state as blocking_state, left(b.query, 50) as last_query
from pg_stat_activity w
cross join lateral unnest(pg_blocking_pids(w.pid)) as x(pid)
join pg_stat_activity b on b.pid = x.pid;
```

Se a lista está vazia, ninguém está bloqueado, e o problema é outro. Para tirar quem bloqueia, veja `postgresql-terminating-rogue-connections`.

Para ter o histórico, ligue o `log_lock_waits`. O log passa a dizer:

```text
process 291 still waiting for ShareLock on transaction 753 after 1005.783 ms
```

### 3. Qual consulta gasta mais?

```sql
select calls,
       round(total_exec_time::numeric)    as total_ms,
       round(mean_exec_time::numeric, 2)  as average_ms,
       left(query, 80)                    as query
from pg_stat_statements
order by total_exec_time desc
limit 10;
```

Em 4 segundos de carga:

| calls | total_ms | average_ms | query |
|---|---|---|---|
| 35346 | **4083** | 0.12 | `UPDATE pgbench_branches ...` |
| 35346 | 1131 | 0.03 | `UPDATE pgbench_tellers ...` |
| 35346 | 785 | 0.02 | `UPDATE pgbench_accounts ...` |

Ordene pelo **total**, não pela média. A primeira consulta leva 0,12 ms e nunca aparece em um log de consultas lentas. Mesmo assim, foi onde a maior parte do tempo passou.

Para ligar, coloque `pg_stat_statements` no `shared_preload_libraries`, reinicie e rode `create extension pg_stat_statements`. Para medir um período, rode `select pg_stat_statements_reset()` no começo.

### 4. E só então, o plano

Com a consulta na mão, o `explain (analyze, buffers)` mostra por que ela é lenta. Procure a diferença entre o `rows` estimado e o real, e um `Seq Scan` com muitas linhas descartadas.

### Acesso sem ser administrador

```sql
grant pg_monitor to support;
```

Um usuário comum vê as outras sessões, mas não o texto das consultas delas. A role `pg_monitor` dá essa visão, sem dar acesso às tabelas.

## Trade-offs

- **O texto das consultas pode ter dados pessoais,** se a aplicação junta valores no SQL. Use parâmetros.
- **As estatísticas se perdem com um reset.** Para ter o histórico, salve-as a cada hora, ou use uma ferramenta de monitoramento.
- **Se o banco está calmo e a aplicação está lenta,** procure o tempo entre os dois: a rede, o pool, ou muitas consultas pequenas (N+1).

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 5, "Troubleshooting", recipes "Checking the pg_stat_activity view", "Checking the pg_stat_statements view", "Deciphering database locks", p. 203-215](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854) - doc
- [PostgreSQL Documentation: The Statistics Collector (pg_stat_activity)](https://www.postgresql.org/docs/current/monitoring-stats.html) - doc
- [PostgreSQL Documentation: pg_stat_statements](https://www.postgresql.org/docs/current/pgstatstatements.html) - doc
- [PostgreSQL Documentation: Predefined Roles (pg_monitor, pg_read_all_stats)](https://www.postgresql.org/docs/current/predefined-roles.html) - doc
- [PostgreSQL Documentation: pg_locks](https://www.postgresql.org/docs/current/view-pg-locks.html) - doc
