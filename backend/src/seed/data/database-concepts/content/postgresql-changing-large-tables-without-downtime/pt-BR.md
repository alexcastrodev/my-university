---
version: 1.0
updatedAt: 2026-12-23
title: "PostgreSQL: mudando tabelas grandes sem parar o sistema"
summary: "Um ALTER TABLE de 0,7 ms que parou uma tabela por 4 segundos, quais mudanças são instantâneas e quais regravam tudo, e como dividir as lentas em passos que não bloqueiam."
---
## Objective

Mudar a estrutura de uma tabela com milhões de linhas enquanto a aplicação a usa. Duas coisas derrubam um sistema aqui: uma mudança que **regrava** a tabela, e uma mudança rápida que **espera na fila** e bloqueia todo mundo atrás dela.

## Use Cases

- Uma migração levou 1 segundo no teste e congelou a produção por minutos.
- Acrescentar uma coluna obrigatória, uma chave estrangeira ou um índice único a uma tabela grande.
- Mudar o tipo de uma coluna, como `int` para `bigint` antes que os ids acabem.

## Deep Dive

### O que é instantâneo e o que não é

Medido no PostgreSQL 18, em uma tabela com 5 milhões de linhas:

| Mudança | Tempo | Por quê |
|---|---|---|
| nova coluna com default constante | **0,7 ms** | só o catálogo muda |
| nova coluna com `default gen_random_uuid()` | 4.160 ms | um valor por linha: regrava a tabela |
| `int` para `bigint` | 2.380 ms | regrava a tabela |
| `varchar(10)` para `varchar(20)` | 0,2 ms | o que está lá continua cabendo |
| `varchar(20)` para `varchar(5)` | 1.835 ms | regrava a tabela |
| `set not null` | 525 ms | lê tudo para conferir |

Quase todo `ALTER TABLE` pega uma trava `ACCESS EXCLUSIVE`, que bloqueia até `SELECT`. O tempo na tabela é o tempo com a tabela **parada**. Com 500 milhões de linhas, multiplique por 100.

### A fila de travas

Este é o acidente mais comum. Um relatório está lendo a tabela há alguns segundos. Alguém roda um `ALTER` que leva 0,7 ms. Ele precisa esperar o relatório. E tudo que chega **depois** dele espera também:

```
relatório                                6 s, só lendo
ALTER TABLE orders ADD COLUMN x int      esperou 4.965 ms
SELECT id FROM orders WHERE id = 5       esperou 3.978 ms
```

O `SELECT` não conflita com o relatório. Ele conflita com o `ALTER` que está na frente dele na fila. Uma mudança instantânea parou a tabela durante todo o relatório.

### `lock_timeout`: desista rápido

```sql
SET lock_timeout = '500ms';
ALTER TABLE orders ADD COLUMN x int;
-- ERROR:  canceling statement due to lock timeout
```

No mesmo cenário, o `ALTER` desistiu em 501 ms e o `SELECT` esperou 398 ms. A ferramenta de migração tenta de novo depois de alguns segundos, até achar um momento livre. **Use isso em toda migração.**

### Restrições em dois passos

Conferir as linhas que já existem é o que demora. O PostgreSQL permite separar as duas partes:

```sql
-- 1. vale para as linhas novas; leva 0,7 ms
ALTER TABLE orders ADD CONSTRAINT orders_customer_fk
    FOREIGN KEY (customer_id) REFERENCES customers NOT VALID;

-- 2. confere as antigas; 401 ms, sem bloquear leituras e escritas
ALTER TABLE orders VALIDATE CONSTRAINT orders_customer_fk;
```

O total é o mesmo. A diferença é que a parte lenta usa uma trava mais fraca (`SHARE UPDATE EXCLUSIVE`), que deixa a aplicação ler e escrever. Rode os dois passos em **transações separadas**: na mesma, a trava forte do primeiro dura até o fim do segundo.

Desde o PostgreSQL 18, isso também vale para `NOT NULL`:

```sql
ALTER TABLE orders ADD CONSTRAINT total_not_null NOT NULL total NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT total_not_null;
```

### Único, sem bloquear

```sql
CREATE UNIQUE INDEX CONCURRENTLY orders_code_uq ON orders (code);
ALTER TABLE orders ADD CONSTRAINT orders_code_uq UNIQUE USING INDEX orders_code_uq;
```

Veja em `postgresql-concurrent-index-creation` o índice inválido que sobra quando isso falha.

### Quando regravar é inevitável

Para `int` virar `bigint`, faça a mudança em partes, com uma coluna nova:

1. Acrescente `id_new bigint`, sem default.
2. A aplicação grava nas duas (ou um trigger faz isso).
3. Preencha as linhas antigas em **lotes** de alguns milhares, com um `COMMIT` em cada um:

```sql
UPDATE orders SET id_new = id
WHERE id > :last AND id <= :last + 5000 AND id_new IS NULL;
```

4. Confira que nada falta. A aplicação passa a ler da nova.
5. Remova a antiga, em outro deploy.

Um só `UPDATE` da tabela inteira seguraria as travas de todas as linhas até o fim, e deixaria uma cópia morta de cada uma (veja `postgresql-mvcc-vacuum-and-isolation-levels`).

### A ordem em relação ao deploy

Durante um deploy, a versão antiga e a nova da aplicação rodam juntas. Por isso a estrutura precisa servir às duas:

- **Acrescentar**: primeiro a migração, depois o código.
- **Remover**: primeiro o código para de usar, depois a migração, em um deploy posterior.
- **Renomear**: não existe. É um acréscimo, uma cópia e uma remoção.

### Antes de rodar

```sql
SELECT pid, now() - xact_start AS age, state, left(query, 60)
FROM pg_stat_activity
WHERE xact_start IS NOT NULL ORDER BY xact_start LIMIT 5;
```

Uma transação antiga nessa lista é a que vai segurar a sua migração.

## Trade-offs

- **Mais passos e mais deploys.** Para uma tabela com 10 mil linhas, o `ALTER` direto é o certo.
- **Uma restrição `NOT VALID` não garante nada sobre o passado.** Agende a validação, ou ela será esquecida.
- **O `lock_timeout` faz a migração falhar.** É de propósito, mas o pipeline precisa saber repeti-la.
- **Uma tabela com duas versões da coluna confunde.** A transição deve durar dias, não meses.
- **Os tempos são de uma máquina, com a tabela na memória.** O que vale comparar é instantâneo contra proporcional ao tamanho.

## Documentation Links

- [PostgreSQL 18: ALTER TABLE](https://www.postgresql.org/docs/18/sql-altertable.html) - doc
- [PostgreSQL 18: Explicit Locking](https://www.postgresql.org/docs/18/explicit-locking.html) - doc
