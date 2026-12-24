---
version: 1.1
updatedAt: 2026-12-24
title: Reduzindo a Disputa com Criação Concorrente de Índices
summary: Como criar um índice sem parar as escritas e como descobrir um índice inválido que ficou para trás.
---
## Objective

O `create index` bloqueia todas as escritas na tabela até terminar. Em uma tabela grande, isso para a aplicação. O `concurrently` evita isso, mas pode falhar e deixar para trás um índice que ninguém usa. Esta lição mostra como criar um índice em produção e como verificar se deu certo.

## Use Cases

- Criar um índice em uma tabela em uso.
- Descobrir por que um índice existe e não é usado.
- Escrever uma migration segura.

## Deep Dive

Rodei tudo com PostgreSQL 17, em uma tabela com 2 milhões de linhas, com outra conexão inserindo sem parar.

### A diferença

| Comando | Tempo de criação | Insert mais lento |
|---|---|---|
| `create index` | 677 ms | **681 ms**, a criação inteira |
| `create index concurrently` | 882 ms | 92 ms |

Em uma tabela 100 vezes maior, o primeiro pararia as escritas por mais de um minuto.

```sql
create index concurrently orders_customer_idx on orders (customer_id);
```

Ele lê a tabela duas vezes, por isso leva mais tempo no total. Em troca, a aplicação continua.

```mermaid
sequenceDiagram
    participant W as Escritas
    participant PG as CREATE INDEX CONCURRENTLY

    PG->>PG: registra o índice como INVALID
    par as escritas continuam
        W->>PG: insert, update, delete
    and
        PG->>PG: leitura 1, constrói o índice
    end
    par as escritas continuam
        W->>PG: insert, update, delete
    and
        PG->>PG: leitura 2, pega o que chegou durante a leitura 1
    end
    PG->>PG: espera as transações antigas, marca como VALID
```

### Ele pode falhar e deixar restos

Tentei criar um índice único em uma tabela com valores repetidos. Deu erro, e o índice ficou lá, **inválido**:

```sql
select indexrelid::regclass as index
from pg_index
where not indisvalid;
```

Um índice inválido não ajuda nenhuma consulta e ainda pode ser atualizado nas escritas. E a armadilha: rodar de novo com `if not exists` respondeu `already exists, skipping`. A migration passa, e o índice nunca funciona.

O certo é apagar e criar de novo:

```sql
drop index concurrently if exists orders_customer_idx;
create index concurrently orders_customer_idx on orders (customer_id);
```

### Não dentro de uma transação

`CREATE INDEX CONCURRENTLY cannot run inside a transaction block`. As ferramentas de migration abrem uma transação por padrão. No Flyway, coloque `executeInTransaction=false` em um arquivo `.conf` com o nome do script. No Rails, use `disable_ddl_transaction!`. No EF Core, `migrationBuilder.Sql(..., suppressTransaction: true)`.

### Ele espera as transações antigas

Com uma transação aberta por 6 segundos em outra conexão, a criação levou **4,5 segundos** em vez de menos de 1. Uma transação esquecida o faz esperar para sempre. Se ele parece parado, olhe o `pg_stat_activity`. O progresso está em `pg_stat_progress_create_index`.

### Cuidado também com o `alter table`

Um `select` estava em uma transação aberta. Chegou um `alter table ... add column`, que é instantâneo mas precisa de um lock exclusivo, e começou a esperar. O próximo `select`, bem simples, ficou atrás dele na fila: **3,5 segundos** parado. Coloque sempre um limite antes de uma mudança de estrutura:

```sql
set lock_timeout = '2s';
alter table orders add column note text;   -- se falhar, tente de novo mais tarde
```

## Trade-offs

- **Em uma tabela nova ou vazia, use o `create index` comum.** É mais rápido e não deixa restos.
- **Para trocar um índice que cresceu demais, use `reindex index concurrently`.**
- **Em uma tabela particionada, o `concurrently` não funciona diretamente.** Crie-o em cada partição e junte-os com `alter index ... attach partition`.

## Documentation Links

- Shaun Thomas, "PostgreSQL 12 High Availability Cookbook", 3ª edição (Packt, 2020): Capítulo 3, "Minimizing Downtime", receita "Reducing contention with concurrent indexes", p. 114-117: doc
- [PostgreSQL Documentation: CREATE INDEX (Building Indexes Concurrently)](https://www.postgresql.org/docs/current/sql-createindex.html): doc
- [PostgreSQL Documentation: REINDEX (Rebuilding Indexes Concurrently)](https://www.postgresql.org/docs/current/sql-reindex.html): doc
