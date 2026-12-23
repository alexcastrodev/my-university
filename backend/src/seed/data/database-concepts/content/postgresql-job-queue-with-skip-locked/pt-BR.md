---
version: 1.0
updatedAt: 2026-12-23
title: "PostgreSQL: fila de trabalhos com SKIP LOCKED"
summary: "Oito workers na mesma fila: sem trava, o mesmo trabalho foi feito até 8 vezes; com FOR UPDATE, quase tudo parou; com SKIP LOCKED, 10 mil trabalhos sem nenhuma repetição."
---
## Objective

Usar uma tabela do PostgreSQL como fila de trabalhos, com vários workers e nenhum trabalho feito duas vezes ao mesmo tempo. Três palavras de SQL, `FOR UPDATE SKIP LOCKED`, separam uma fila correta de uma que repete trabalho ou fica parada.

## Use Cases

- Enviar e-mails, gerar arquivos ou chamar uma API externa fora da requisição.
- Criar o trabalho **na mesma transação** do pedido, para que um não exista sem o outro.
- Evitar um message broker enquanto o volume não pede um.

## Deep Dive

### A tabela

```sql
CREATE TABLE jobs (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payload    jsonb NOT NULL,
    run_at     timestamptz NOT NULL DEFAULT now(),
    attempts   int NOT NULL DEFAULT 0,
    done_at    timestamptz
);
CREATE INDEX jobs_pending ON jobs (run_at, id) WHERE done_at IS NULL;
```

O índice parcial só tem os trabalhos pendentes, então continua pequeno mesmo com milhões de terminados.

### Três formas de pegar o próximo trabalho

Todas fazem `SELECT ... WHERE done_at IS NULL ORDER BY id LIMIT 1`. Só o final muda. Oito workers, 5 ms de trabalho cada, 8 segundos:

| Final da consulta | Execuções | Trabalhos distintos | Repetições |
|---|---|---|---|
| nada | 10.547 | 1.336 | o mesmo trabalho até **8 vezes** |
| `FOR UPDATE` | 1.274 | 1.274 | nenhuma |
| **`FOR UPDATE SKIP LOCKED`** | **10.194** | **10.194** | nenhuma |

- **Sem trava**, os oito leem a mesma primeira linha e todos fazem o trabalho.
- **Com `FOR UPDATE`**, está correto, mas os oito esperam pela mesma linha. Quando ela é liberada, já está feita, e eles voltam sem nada. Oito workers rendem o que um renderia.
- **Com `SKIP LOCKED`**, cada um pula as linhas que outros seguram e pega a próxima livre.

### O worker

```sql
BEGIN;
SELECT id, payload FROM jobs
WHERE done_at IS NULL AND run_at <= now()
ORDER BY run_at, id
LIMIT 1
FOR UPDATE SKIP LOCKED;
-- faz o trabalho
UPDATE jobs SET done_at = now() WHERE id = $1;
COMMIT;
```

Se o worker morre, a conexão cai, o PostgreSQL desfaz a transação e o trabalho volta a ficar livre. Não há "trabalho preso" para procurar.

A execução é **pelo menos uma vez**: o worker pode terminar o trabalho e morrer antes do `COMMIT`. O trabalho precisa ser idempotente (veja `idempotency`).

### Trabalhos longos: não mantenha a transação aberta

Uma transação aberta ocupa uma conexão e impede a limpeza de linhas mortas no banco inteiro. Se o trabalho leva mais que alguns segundos, pegue-o com um prazo e feche a transação:

```sql
UPDATE jobs SET run_at = now() + interval '5 minutes', attempts = attempts + 1
WHERE id = (
    SELECT id FROM jobs
    WHERE done_at IS NULL AND run_at <= now()
    ORDER BY run_at, id LIMIT 1
    FOR UPDATE SKIP LOCKED)
RETURNING id, payload, attempts;
```

O trabalho fica invisível por 5 minutos. Se ninguém o termina, ele volta sozinho. Se o trabalho demora mais que o prazo, outro worker vai começá-lo, então renove o prazo durante o trabalho.

### Erros e novas tentativas

```sql
UPDATE jobs
SET run_at = now() + interval '10 seconds' * power(2, attempts)
WHERE id = $1;
```

Depois de algumas tentativas, mova o trabalho para uma tabela de falhas e envie um alerta. Sem esse limite, um trabalho que sempre falha ocupa os workers para sempre.

### Ser avisado em vez de perguntar

`LISTEN` e `NOTIFY` acordam o worker quando chega um trabalho. O aviso se perde se ninguém estiver ouvindo, então mantenha também uma consulta de tempos em tempos. `LISTEN` não funciona através do PgBouncer no modo de transação.

### Limpeza

Cada trabalho terminado é uma linha que foi atualizada: serviço para o VACUUM. Apague os antigos em lotes, ou particione por dia e descarte a partição inteira (veja `postgresql-table-partitioning`).

### Bibliotecas prontas

Em Java, JobRunr e db-scheduler usam essa técnica. Em Ruby, Solid Queue. Em Node, pg-boss e Graphile Worker. Use uma delas em produção: já resolveram a renovação, as novas tentativas e o painel.

## Trade-offs

- **É um sistema a menos para operar**, e o trabalho nasce na mesma transação dos dados. Esse é o argumento mais forte a favor.
- **Ela disputa com os seus dados** conexões, disco e VACUUM. Para dezenas de milhares de mensagens por segundo, ou vários consumidores do mesmo evento, use um broker (veja `message-brokers-queues-vs-logs`).
- **Não há ordem estrita.** Com `SKIP LOCKED`, o trabalho 2 pode terminar antes do 1. Se a ordem por cliente importa, é preciso uma trava por cliente.
- **Não serve para relatórios.** A consulta pula linhas de propósito, então o resultado é incompleto por definição.

## Documentation Links

- [PostgreSQL 18: SELECT, The Locking Clause](https://www.postgresql.org/docs/18/sql-select.html) - doc
- [PostgreSQL 18: Explicit Locking](https://www.postgresql.org/docs/18/explicit-locking.html) - doc
