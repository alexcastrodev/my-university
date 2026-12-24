---
version: 1.1
updatedAt: 2026-12-24
title: "Pooling e Proxy de Conexões: HAProxy e PgBouncer"
summary: Como o PgBouncer atende 100 clientes com 10 conexões, e o que para de funcionar quando você o coloca no meio.
---
## Objective

Cada conexão do PostgreSQL é um processo, e a quantidade é limitada. Com várias instâncias da aplicação, o limite acaba rápido. O PgBouncer recebe centenas de clientes e usa poucas conexões reais. Esta lição mede o ganho e mostra o que **para de funcionar** quando você o coloca no meio.

## Use Cases

- Resolver o erro `too many clients already`.
- Preparar o banco para muitas instâncias ou para funções serverless.
- Mandar as escritas para o servidor certo depois de uma falha.

## Deep Dive

Rodei tudo com PostgreSQL 17, com um limite de 60 conexões, e PgBouncer 1.26.

### O ganho

| Teste | Direto | Com PgBouncer, 10 conexões reais |
|---|---|---|
| 100 clientes | **erro**, `too many clients already` | 47.943 consultas por segundo |
| 50 clientes, abrindo uma conexão para cada consulta | 2.494 por segundo | 6.959 por segundo |

Cem clientes dividiram 10 conexões. Isso funciona porque cada consulta é curta: a conexão fica livre a maior parte do tempo.

### A configuração

```ini
[databases]
app = host=10.0.0.10 port=5432

[pgbouncer]
listen_port = 6432
pool_mode = transaction
max_client_conn = 1000
default_pool_size = 10
max_prepared_statements = 100
```

O `pool_mode` decide quando a conexão volta para o pool:

| Modo | Volta | Para |
|---|---|---|
| `session` | quando o cliente desconecta | compatibilidade total, pouco ganho |
| `transaction` | no fim de cada transação | a escolha comum |

### O que quebra no modo `transaction`

A próxima transação pode usar outra conexão, e o que você deixou na anterior fica para **outra pessoa**. Rodei `set work_mem = '77MB'` em um cliente. Outro cliente, logo depois, perguntou o valor: **77MB**.

| Não use | Troque por |
|---|---|
| `set ...` | `set local ...`, dentro da transação |
| `pg_advisory_lock` | `pg_advisory_xact_lock` |
| `listen` | uma conexão direta |
| tabela temporária entre transações | tudo em uma transação |

O caso do `set` é grave se você o usa para dizer quem é o cliente atual, na segurança por linha: um cliente pode ver os dados de outro. Com `set local`, o valor acabou junto com a transação no meu teste.

Os prepared statements, que antes eram um problema, funcionam desde a versão 1.21, com `max_prepared_statements` maior que zero. No meu teste: 45.350 por segundo, sem erros.

### Quantas conexões?

Comece com o dobro do número de núcleos do processador. Mais conexões que isso costumam só criar uma fila dentro do banco. Lembre-se de somar: 10 instâncias com um pool de 20 são 200 conexões, antes de qualquer PgBouncer.

### E se o servidor muda?

O PgBouncer não sabe qual servidor é o principal. O HAProxy verifica isso a cada 3 segundos, perguntando ao Patroni:

```text
listen postgres_write
    bind *:5000
    option httpchk GET /primary
    http-check expect status 200
    default-server inter 3s fall 3 rise 2 on-marked-down shutdown-sessions
    server pg1 10.0.0.10:5432 check port 8008
    server pg2 10.0.0.11:5432 check port 8008
```

Só o principal responde 200 em `/primary`. Depois de uma falha, as conexões novas vão para o servidor novo. Para leitura, crie outra entrada com `GET /replica`.

## Trade-offs

- **Se a aplicação tem uma instância só, o pool dela basta** (o HikariCP, por exemplo).
- **O PgBouncer vira mais um ponto de falha.** Tenha dois, ou coloque um ao lado de cada aplicação.
- **Migrations e backups devem se conectar direto,** sem passar pelo pool.

## Documentation Links

- [Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3ª edição (Packt, 2020): Capítulo 4, "Proxy and Pooling Resources"](https://www.packtpub.com/en-us/product/postgresql-12-high-availability-cookbook-9781838984854): doc
- [HAProxy Configuration Manual](https://cbonte.github.io/haproxy-dconv/): doc
- [PgBouncer Configuration Reference](https://www.pgbouncer.org/config.html): doc
- [PgBouncer FAQ](https://www.pgbouncer.org/faq.html): doc
