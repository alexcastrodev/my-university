---
version: 1.1
updatedAt: 2026-12-24
title: "Filas de Tarefa e Jobs Atrasados no Redis"
summary: Filas com listas do Redis: a versão que perde tarefas, a que recupera e o agendamento para depois.
---
## Objective

Uma lista no Redis vira uma fila com dois comandos. O problema é que a versão simples **perde a tarefa** se o programa morre no meio. Esta lição mostra essa perda, a versão que recupera e como agendar uma tarefa para depois.

## Use Cases

- Enviar e-mails fora do pedido do usuário.
- Agendar um lembrete para amanhã.
- Decidir quando usar uma biblioteca pronta.

## Deep Dive

Rodei tudo com Redis 8.12.

### A fila simples

```text
RPUSH jobs '{"id":1,"type":"email"}'
BLPOP jobs 5
```

Quem cria coloca em uma ponta, e quem trabalha tira da outra. O `BLPOP` espera até 5 segundos por uma tarefa, sem perguntar o tempo todo.

A falha: coloquei 3 tarefas, tirei uma e "matei" o programa. Sobraram 2. A primeira **não existia mais em lugar nenhum**.

### A fila que recupera

Mova, em vez de tirar:

```text
BLMOVE jobs jobs:working LEFT RIGHT 5
LREM jobs:working 1 '{"id":1,"type":"email"}'
```

A tarefa vai para uma segunda lista, no mesmo comando. Você só a remove de lá quando termina. Se o programa morre, ela continua em `jobs:working`, e outro processo devolve à fila o que está parado há tempo demais.

Se você precisa disso, considere um **stream**: ele já faz esse controle, com `XREADGROUP`, `XACK` e `XAUTOCLAIM` (veja `redis-streams`).

### Tarefas para depois

Um sorted set com a hora como pontuação:

```text
ZADD jobs:later 1766620800000 '{"id":2,"type":"reminder"}'
```

A cada segundo, um programa move para a fila normal o que já venceu:

```lua
local jobs = redis.call('ZRANGE', KEYS[1], '-inf', ARGV[1], 'BYSCORE', 'LIMIT', 0, 100)
for _, job in ipairs(jobs) do
  redis.call('ZREM', KEYS[1], job)
  redis.call('RPUSH', KEYS[2], job)
end
return #jobs
```

Precisa ser um script. Com comandos separados, se ele morre entre o `ZREM` e o `RPUSH`, a tarefa some. Ele pode rodar em todos os servidores: cada tarefa é movida uma vez só.

### Toda tarefa pode rodar duas vezes

Se o programa termina o trabalho e morre **antes** de confirmar, a tarefa volta. Nenhuma fila evita isso. Faça a tarefa de um jeito que repetir não cause dano:

- salve o id da tarefa no banco, com um `unique`, junto com o resultado;
- para pagamentos, envie a mesma chave de idempotência em cada tentativa.

### Erros

Ao falhar, não devolva na hora. Agende para depois, aumentando a espera: 10 s, 1 min, 10 min. Depois de 5 tentativas, mova para `jobs:failed` e crie um alerta.

### Antes de escrever a sua

| Situação | Use |
|---|---|
| Node.js | BullMQ |
| Python | Celery ou RQ |
| Java, .NET | uma fila no banco, ou RabbitMQ |
| Os dados já estão no PostgreSQL | uma tabela com `for update skip locked` |

A última tem uma grande vantagem: a tarefa é criada na **mesma transação** do dado. Com o Redis, o pedido pode ser salvo, e a tarefa perdida, se o programa morre entre os dois.

## Trade-offs

- **Sem o AOF ligado, uma falha do Redis leva a fila** (veja `redis-persistence-rdb-vs-aof`).
- **Não divida o Redis do cache.** Com a política que apaga chaves antigas, a sua fila pode ser apagada.
- **Vigie o tamanho,** com `LLEN jobs`. Uma fila que só cresce quer dizer que faltam trabalhadores.

## Documentation Links

- [Josiah Carlson, "Redis in Action" (Manning, 2013), Chapter 6, "Application components in Redis," section 6.4 "Task queues" (6.4.1 First-in, first-out queues; 6.4.2 Delayed tasks), p. 134-140] - doc
- [Redis Documentation: Redis job queue (use case guide)](https://redis.io/docs/latest/develop/use-cases/job-queue/) - doc
- [Redis Documentation: LPUSH](https://redis.io/docs/latest/commands/lpush/) - doc
- [Redis Documentation: BLPOP](https://redis.io/docs/latest/commands/blpop/) - doc
- [Redis Documentation: BLMOVE (non-deprecated replacement for BRPOPLPUSH)](https://redis.io/docs/latest/commands/blmove/) - doc
- [Redis Documentation: ZADD](https://redis.io/docs/latest/commands/zadd/) - doc
- [Redis Documentation: ZRANGEBYSCORE](https://redis.io/docs/latest/commands/zrangebyscore/) - doc
- [Redis Documentation: Redis Streams (consumer groups, at-least-once delivery)](https://redis.io/docs/latest/develop/data-types/streams/) - doc
