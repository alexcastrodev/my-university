---
version: 1.0
updatedAt: 2026-12-23
title: "Deadlocks no PostgreSQL e a ordem das travas"
summary: "Por que duas transações corretas travam uma à outra. Com 16 conexões e 20 contas, travar na ordem do pedido deu 49 transações por segundo; pelo menor id, 27.756. E três deadlocks que surpreendem."
---
## Objective

Entender por que duas transações corretas podem travar uma à outra para sempre, como o PostgreSQL sai disso, e como escrever o código para que não aconteça: **trave sempre na mesma ordem**.

## Use Cases

- `ERROR: deadlock detected` aparece no log algumas vezes por dia.
- Transferências, estoque e qualquer operação que muda várias linhas.
- Lotes que atualizam as mesmas linhas a partir de mais de um processo.

## Deep Dive

### Como acontece

| Tempo | Transação A | Transação B |
|---|---|---|
| 1 | `UPDATE account ... WHERE id = 1` | |
| 2 | | `UPDATE account ... WHERE id = 2` |
| 3 | `UPDATE account ... WHERE id = 2` espera por B | |
| 4 | | `UPDATE account ... WHERE id = 1` espera por A |

Ninguém vai terminar nunca. Depois de esperar `deadlock_timeout` (1 segundo por padrão), o PostgreSQL procura um ciclo e cancela uma das duas:

```
ERROR:  deadlock detected
DETAIL:  Process 135 waits for ShareLock on transaction 786; blocked by process 139.
         Process 139 waits for ShareLock on transaction 785; blocked by process 135.
HINT:  See server log for query details.
```

A outra continua normalmente. O código do erro é `40P01`. O **log do servidor** mostra o SQL das duas, e é por ali que a investigação começa.

### O custo não está no erro, está na espera

Transferências entre 20 contas, com 16 conexões, por 12 segundos:

| Como as duas linhas são travadas | Transações por segundo | Deadlocks |
|---|---|---|
| na ordem em que o pedido veio | **49** | 17 |
| o menor `id` primeiro | **27.756** | 0 |

Só 17 deadlocks, mas cada um mantém duas linhas travadas por 1 segundo. Com poucas contas, todos acabam na fila de quem está esperando. O exemplo é extremo de propósito: com milhões de contas o conflito é raro, e é por isso que ele só aparece em produção.

### A correção: uma só ordem

```java
var first  = from.id() < to.id() ? from : to;
var second = from.id() < to.id() ? to : from;
repository.lock(first.id());
repository.lock(second.id());
```

Ou uma só ida ao banco, antes de mudar qualquer coisa:

```sql
BEGIN;
SELECT id FROM account WHERE id IN (7, 3) ORDER BY id FOR UPDATE;
UPDATE account SET balance = balance - 10 WHERE id = 7;
UPDATE account SET balance = balance + 10 WHERE id = 3;
COMMIT;
```

Com `ORDER BY ... FOR UPDATE`, o mesmo teste deu 23.037 por segundo e nenhum deadlock.

### Um só UPDATE não basta

```sql
UPDATE account SET balance = balance + ... WHERE id IN (7, 3);
```

Foi o mais rápido (42.618 por segundo), mas **ainda teve 7 deadlocks**. Um `UPDATE` não tem `ORDER BY`: cada execução trava as linhas na ordem em que as encontra, e essa ordem pode mudar. Para lotes grandes, trave antes com `ORDER BY`.

### Três que surpreendem

**Inserir também trava.** Duas transações inserem os mesmos valores únicos na ordem oposta, `java` e depois `sql`, `sql` e depois `java`. Resultado: `deadlock detected ... while inserting index tuple`. Ordene a lista antes do insert em lote.

**Passar de uma trava fraca para uma forte.** Duas transações fazem `SELECT ... FOR SHARE` na mesma linha e depois as duas tentam o `UPDATE`. Cada uma espera a outra soltar. Se você vai mudar a linha, peça `FOR UPDATE` desde o começo.

**A ordem vem do framework.** O Hibernate envia os `UPDATE`s na ordem em que as entidades entraram na sessão. `hibernate.order_updates=true` os ordena pela chave.

E uma que as pessoas temem sem necessidade: inserir um filho e depois mudar o pai, em duas transações ao mesmo tempo, **não** deu deadlock. A trava da chave estrangeira (`FOR KEY SHARE`) convive com um `UPDATE` que não mexe na chave.

### Mesmo assim, esteja pronto para repetir

Um deadlock não corrompe dados: a transação cancelada não deixou nada para trás. Repita **a transação inteira**, poucas vezes, com uma pequena espera aleatória. No Spring:

```java
@Retryable(includes = CannotAcquireLockException.class, maxRetries = 3, delay = 50, jitter = 50)
@Transactional
public void transfer(...) { ... }
```

Não faça uma chamada HTTP nem envie um e-mail ali dentro: poderia ser repetido.

### Acompanhando

```sql
SELECT datname, deadlocks FROM pg_stat_database;
```

O contador só cresce. Crie um alerta para quando ele acelerar. E ligue `log_lock_waits`, que registra quem esperou mais que `deadlock_timeout`, mesmo sem deadlock.

## Trade-offs

- **Travar em ordem exige conhecer todas as linhas antes.** Quando a segunda depende da primeira, a alternativa é aceitar a repetição.
- **`FOR UPDATE` cria uma fila.** Evita o deadlock, mas uma linha muito disputada continua sendo atendida uma a uma.
- **Reduzir `deadlock_timeout` não é uma correção.** Acha o ciclo mais cedo, e gasta CPU procurando um ciclo em toda espera normal.
- **Transações curtas ajudam mais que qualquer ajuste.** Menos tempo com a trava, menos chance de cruzar.

## Documentation Links

- [PostgreSQL Documentation: Explicit Locking](https://www.postgresql.org/docs/18/explicit-locking.html) - doc
- [PostgreSQL Documentation: Lock Management](https://www.postgresql.org/docs/18/runtime-config-locks.html) - doc
