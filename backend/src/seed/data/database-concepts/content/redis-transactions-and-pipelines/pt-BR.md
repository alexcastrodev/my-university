---
version: 1.1
updatedAt: 2026-12-24
title: "Transações e Pipelines no Redis"
summary: Por que o MULTI não desfaz nada, quanto um pipeline acelera e o que usar para ler, decidir e escrever com segurança.
---
## Objective

`MULTI` e `EXEC` parecem uma transação de banco de dados, mas **não desfazem nada** quando um comando falha. E um pipeline, que parece a mesma coisa, é só um jeito de viajar menos pela rede, até 60 vezes mais rápido. Esta lição separa os dois e mostra o que usar para decidir algo com segurança.

## Use Cases

- Enviar centenas de comandos sem esperar um por um.
- Tirar uma unidade do estoque sem vender mais do que existe.
- Saber o que acontece quando um comando falha no meio.

## Deep Dive

Rodei tudo com Redis 8.12.

### Pipeline: menos viagens

Sem ele, cada comando espera a resposta do anterior. Com ele, 100 vão juntos:

| Um cliente só | `SET` por segundo |
|---|---|
| Um por um | 32.000 |
| Grupos de 100 | **1.984.000** |

Isso foi na mesma máquina. Com uma rede de verdade, a diferença tende a ser maior. As bibliotecas de cliente têm isso pronto. Use grupos de algumas centenas ou milhares, porque as respostas ficam na memória até o fim.

Um pipeline **não é** uma transação: comandos de outros clientes podem entrar no meio.

### `MULTI`: ninguém entra no meio, mas não desfaz

```text
SET a 10
SET name ana
MULTI
INCR a
INCR name
INCR a
EXEC
```

O segundo `INCR` falha, porque `name` não é um número:

```text
11
ERR value is not an integer or out of range
12
```

O `a` ficou em **12**. Os outros comandos foram executados, e nada foi desfeito. Confira cada resposta do `EXEC`.

Um erro no **nome** do comando é diferente: o Redis percebe antes e recusa tudo (`EXECABORT`).

### Decidir com o valor lido

Dentro do `MULTI` não dá para ler um valor e decidir: as respostas só vêm no fim. Há três saídas.

**1. `WATCH`:** o `EXEC` só acontece se ninguém mudou a chave.

```text
WATCH stock:42
GET stock:42
MULTI
SET stock:42 0
EXEC
```

```mermaid
sequenceDiagram
    participant A as Cliente A
    participant R as Redis
    participant B as Cliente B

    A->>R: WATCH stock:42
    A->>R: GET stock:42
    B->>R: SET stock:42 5
    A->>R: MULTI, SET stock:42 0, EXEC
    R-->>A: nil, nada executado
    Note over A: ler de novo e repetir
```

Você precisa escrever a repetição. Com muita disputa pela mesma chave, ela repete muitas vezes.

**2. Um script:** ele roda inteiro dentro do Redis, sem ninguém no meio.

```lua
local stock = tonumber(redis.call('GET', KEYS[1]) or '0')
if stock <= 0 then return -1 end
return redis.call('DECR', KEYS[1])
```

Eu tinha 100 unidades, e 5 programas fizeram 200 tentativas ao mesmo tempo. O estoque terminou em **0** e não ficou negativo.

**3. Um comando pronto:** na versão 8.4, o `SET` aprendeu a comparar. É o mais simples quando você só troca um valor:

```text
SET order:9 paid IFEQ pending
```

Só escreve se o valor atual é `pending`. Também funcionou no Valkey 9.2.

### Escolha

| Você quer | Use |
|---|---|
| Velocidade | pipeline |
| Várias escritas que aparecem juntas | `MULTI` |
| Ler, decidir, escrever | script, ou `IFEQ` |

## Trade-offs

- **Um script lento trava todo mundo.** Outro cliente recebeu `BUSY Redis is busy running a script`. Não faça laços grandes nele.
- **Em um cluster, todas as chaves precisam estar no mesmo slot,** no `MULTI` e nos scripts.
- **Se você precisa desfazer, use um banco relacional.**

## Documentation Links

- [Maxwell Dayvson Da Silva & Hugo Lopes Tavares, "Redis Essentials" (Packt, 2015), Chapter 4, "Commands (Where the Wild Things Are)," sections "Transactions" and "Pipelines," p. 81-85] - doc
- [Josiah Carlson, "Redis in Action" (Manning, 2013), Chapter 3.7.2 "Basic Redis transactions," p. 58-60, and Chapter 4.5 "Non-transactional pipelines," p. 84-87] - doc
- [Redis Documentation: Transactions (MULTI, EXEC, DISCARD, WATCH, errors inside a transaction, optimistic locking, Redis scripting and transactions)](https://redis.io/docs/latest/develop/using-commands/transactions/) - doc
- [Redis Documentation: SET command (IFEQ/IFNE/IFDEQ/IFDNE compare-and-set options, Redis 8.4+)](https://redis.io/docs/latest/commands/set/) - doc
- [Redis Documentation: Scripting with Lua (EVAL, atomicity guarantees)](https://redis.io/docs/latest/develop/programmability/eval-intro/) - doc
- [Redis Documentation: Redis Functions (FUNCTION LOAD, FCALL, Redis 7.0+)](https://redis.io/docs/latest/develop/programmability/functions-intro/) - doc
- [Redis Blog: "You Don't Need Transaction Rollbacks in Redis"](https://redis.io/blog/you-dont-need-transaction-rollbacks-in-redis/) - doc
