---
version: 1.1
updatedAt: 2026-12-24
title: "Padrões de Aplicação com Redis: Cache, Armazenamento de Sessão e Rate Limiting"
summary: Cache, sessão e limite de pedidos com Redis, com as armadilhas que só aparecem com muitos usuários ao mesmo tempo.
---
## Objective

Três usos pagam um Redis: cache, sessão e limite de pedidos. Os três têm uma armadilha que só aparece com muitos usuários ao mesmo tempo. No meu teste, um cache que venceu fez 30 programas repetirem a mesma conta pesada. Esta lição mostra a versão correta de cada um.

## Use Cases

- Aliviar uma consulta lenta que todos fazem.
- Manter o login dos usuários em vários servidores.
- Limitar quantos pedidos cada cliente faz.

## Deep Dive

Rodei tudo com Redis 8.12.

### Cache: olhe, calcule, salve

```text
GET page:home
SET page:home "..." EX 60
DEL page:home
```

Olhe no Redis. Se não está lá, busque no banco e salve com um prazo. Ao mudar o dado, salve no banco **primeiro**, e depois apague a chave. Mesmo assim, alguém pode gravar o valor antigo nesse meio-tempo; o prazo é o que limita esse erro. Nunca salve sem um.

### Quando todos calculam juntos

A chave venceu, e 30 pedidos chegaram no mesmo instante:

| | Contas pesadas |
|---|---|
| Sem proteção | **30** |
| Com uma trava | **1** |

A trava é um `SET page:home:lock 1 NX EX 5`. Quem pega calcula; os outros esperam 100 ms e olham de novo. É justamente com o site cheio que isso salva o banco.

Mais dois cuidados:

- **Varie o prazo:** 60 segundos mais um número aleatório até 10, para muitas chaves não vencerem juntas.
- **Salve também o "não existe",** por alguns segundos. Senão, quem pede ids que não existem sempre chega ao banco.

### Sessão

```text
HSET session:9f2c user 7 cart 3
EXPIRE session:9f2c 1800
```

O id precisa ser longo e aleatório. Renove o prazo a cada acesso. Para desconectar um usuário de todos os lugares, guarde também um set `user:7:sessions` com as sessões dele.

Se o Redis perde os dados, todos precisam entrar de novo. Ligue o AOF (veja `redis-persistence-rdb-vs-aof`) e não use uma política de memória que apague sessões.

### Limite de pedidos

O mais simples é um contador por período:

```lua
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
if n > tonumber(ARGV[1]) then return 0 end
return 1
```

O script garante o prazo. Se você faz um `INCR` e um `EXPIRE` separados, e o programa morre no meio, o contador **nunca** vence, e o cliente fica bloqueado para sempre.

Essa versão tem uma falha na virada do período. Com um limite de 100 a cada 2 segundos, enviei pedidos no fim de um e no começo do seguinte. **Passaram 199 em 0,4 segundo.**

Se isso importa, guarde a hora de cada pedido:

```lua
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - ARGV[2])
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[1]) then return 0 end
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1
```

De 150 pedidos, passaram exatamente 100, e não existe virada. Custa mais memória: um item para cada pedido aceito. O `ARGV[3]` é um id único do pedido.

### E se o Redis cair?

Decida antes, para cada uso:

| Uso | Sem o Redis |
|---|---|
| Cache | vá ao banco, com um limite para não derrubá-lo também |
| Limite de pedidos | deixe passar, ou recuse: depende do que você protege |
| Sessão | não há saída: precisa de uma réplica |

E use um timeout curto, de cerca de 100 ms. Um cache lento é pior que nenhum.

## Trade-offs

- **Meça quanto ele acerta.** Compare `keyspace_hits` com `keyspace_misses` no `INFO stats`. Abaixo da metade, o cache pode só estar complicando as coisas.
- **Primeiro corrija a consulta.** Um índice que falta é mais barato que um cache.
- **Um cache dentro da aplicação** é ainda mais rápido para dados que quase nunca mudam.

## Documentation Links

- [Josiah Carlson, "Redis in Action" (Manning, 2013), Chapter 2, "Anatomy of a Redis web application," p. 24-36](https://www.manning.com/books/redis-in-action) - doc
- [Josiah Carlson, "Redis in Action" (Manning, 2013), Chapter 5, "Using Redis for application support," sections 5.1-5.2, p. 90-101](https://www.manning.com/books/redis-in-action) - doc
- [Redis Documentation: EXPIRE (TTL semantics, expire accuracy, replication behavior)](https://redis.io/docs/latest/commands/expire/) - doc
- [Redis Documentation: SETEX (equivalence to SET key value EX seconds)](https://redis.io/docs/latest/commands/setex/) - doc
- [Redis Documentation: SET (EX/PX/NX/XX/GET options)](https://redis.io/docs/latest/commands/set/) - doc
- [Redis Documentation: Sorted sets (ZADD, ZINCRBY, ZREMRANGEBYRANK, ZREMRANGEBYSCORE, ZINTERSTORE)](https://redis.io/docs/latest/develop/data-types/sorted-sets/) - doc
- [Redis Documentation: Redis rate limiter use case (fixed window, sliding window, token bucket)](https://redis.io/docs/latest/develop/use-cases/rate-limiter/) - doc
- [Redis Documentation: Client-side caching reference (RESP3 tracking and invalidation)](https://redis.io/docs/latest/develop/reference/client-side-caching/) - doc
