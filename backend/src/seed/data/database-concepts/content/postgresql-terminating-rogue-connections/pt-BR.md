---
version: 1.1
updatedAt: 2026-12-24
title: "Terminando Conexões Rebeldes: pg_cancel_backend, pg_terminate_backend e tcpkill"
summary: Como achar e tirar uma conexão presa, por que cancelar pode não fazer nada e limites que resolvem sozinhos.
---
## Objective

Uma conexão presa pode parar a aplicação inteira. O PostgreSQL tem dois comandos para tirá-la, e um deles responde "true" mesmo quando não fez nada. Esta lição mostra qual usar, como achar a conexão certa e como configurar limites para você não precisar fazer isso à mão.

## Use Cases

- Parar uma consulta muito pesada.
- Liberar uma tabela presa por uma transação esquecida.
- Configurar limites automáticos.

## Deep Dive

Rodei tudo com PostgreSQL 17.

### Ache o culpado

```sql
select pid, state, usename, application_name,
       age(now(), xact_start) as transaction_open_for,
       pg_blocking_pids(pid)  as blocked_by,
       left(query, 80)        as query
from pg_stat_activity
where backend_type = 'client backend' and pid <> pg_backend_pid()
order by xact_start nulls last;
```

No meu teste, ela mostrou:

| pid | state | blocked_by | query |
|---|---|---|---|
| 283 | **idle in transaction** | {} | `update ... where bid=1` |
| 291 | active | {283} | `update ... where bid=1` |

Quem parece lento é o 291, mas o problema é o 283: ele fez um update, não fez o `commit` e não está fazendo nada. Procure sempre quem está no `blocked_by` dos outros e não espera ninguém.

### Dois comandos

| | `pg_cancel_backend(pid)` | `pg_terminate_backend(pid)` |
|---|---|---|
| O que faz | cancela a consulta atual | fecha a conexão |
| A aplicação | recebe um erro na consulta | perde a conexão |
| `idle in transaction` | **não faz nada** | resolve |

Rodei `pg_cancel_backend(283)`: ele respondeu `true`, e a conexão continuou lá, com o lock. Não havia uma consulta para cancelar. O `true` só significa "o sinal foi enviado".

```sql
select pg_cancel_backend(291);            -- tente este primeiro, para uma consulta lenta
select pg_terminate_backend(283, 5000);   -- espera até 5 s e diz se terminou
```

Com o `terminate`, a transação é desfeita, e o 291 continuou na hora. Desfazer uma transação muito grande é rápido no PostgreSQL, mas deixa linhas mortas para o `vacuum`.

### Nunca use `kill -9`

Matar o processo pelo sistema operacional faz o PostgreSQL **reiniciar tudo**, para proteger a memória compartilhada: todas as conexões caem. As funções acima enviam o sinal certo.

### Várias de uma vez

```sql
select pid, pg_terminate_backend(pid)
from pg_stat_activity
where state = 'idle in transaction'
  and state_change < now() - interval '10 minutes'
  and usename = 'app';
```

Rode primeiro sem a função, para ver a lista. Uma conexão de backup ou de replicação não pode estar nela.

### Previna

```sql
alter role app set idle_in_transaction_session_timeout = '60s';
alter role app set statement_timeout = '30s';
alter role app set lock_timeout = '5s';
```

Com o primeiro em 1 segundo, a minha transação esquecida terminou sozinha, com a mensagem `terminating connection due to idle-in-transaction timeout`. O PostgreSQL 17 também tem o `transaction_timeout`, para o tempo total.

## Trade-offs

- **A conexão volta se a causa é a aplicação.** Procure um `commit` que falta em um caminho de erro, ou uma chamada a uma API externa dentro da transação.
- **Limites por role são mais seguros que os globais:** uma migration ou um relatório pode precisar de mais tempo.
- **A aplicação precisa tratar uma conexão perdida.** Teste isso antes do dia do problema.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3rd Edition (Packt, 2020), Chapter 3, "Minimizing Downtime", recipe "Terminating rogue connections", p. 111-114] - doc
- [PostgreSQL Documentation: System Administration Functions (pg_cancel_backend, pg_terminate_backend)](https://www.postgresql.org/docs/current/functions-admin.html) - doc
- [PostgreSQL Documentation: The Cumulative Statistics System (pg_stat_activity)](https://www.postgresql.org/docs/current/monitoring-stats.html) - doc
- [PostgreSQL Documentation: Resource Consumption (statement_timeout, idle_in_transaction_session_timeout, idle_session_timeout, transaction_timeout)](https://www.postgresql.org/docs/current/runtime-config-client.html) - doc
