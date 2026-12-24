---
version: 1.1
updatedAt: 2026-12-24
title: "Locking Distribuído e Semáforos no Redis"
summary: Uma trava correta no Redis, o erro que apaga a trava de outro e o que fazer quando dois juntos custam dinheiro.
---
## Objective

Três servidores têm a mesma tarefa agendada, e só um deve rodá-la. Uma trava no Redis resolve isso com um comando. Mas a trava tem um prazo, e um programa lento pode continuar trabalhando depois de perdê-la. Esta lição mostra a trava correta, o erro mais comum e o que fazer quando um erro custa dinheiro.

## Use Cases

- Rodar uma tarefa agendada em só um dos servidores.
- Evitar que dois programas calculem o mesmo resultado pesado.
- Limitar quantos usam um recurso ao mesmo tempo.

## Deep Dive

Rodei tudo com Redis 8.12.

### Pegar e soltar

```text
SET lock:report 7f3a... NX PX 30000
DELEX lock:report IFEQ 7f3a...
```

- `NX`: só pega se ninguém tem.
- `PX 30000`: se o programa morrer, ela se solta sozinha em 30 segundos.
- `7f3a...`: um valor **aleatório**, diferente a cada tentativa. Ele diz quem é o dono.
- `DELEX ... IFEQ` (versão 8.4): só apaga se ainda for sua.

Em versões mais antigas, a última é um script. O efeito é o mesmo:

```lua
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
```

### O erro mais comum

Soltar com um simples `DEL`. Fiz o A demorar mais que o prazo:

1. O A pegou a trava. O prazo acabou.
2. O B pegou a trava, corretamente.
3. O A terminou e fez `DEL`. **Ele apagou a trava do B.**
4. O C pegou a trava, com o B ainda trabalhando.

Dois ao mesmo tempo, e nenhum erro. Com o `IFEQ`, o passo 3 responde 0 e não apaga nada.

### O prazo pode acabar no meio do trabalho

Mesmo com tudo certo, o A pode congelar (uma pausa do garbage collector, uma rede lenta) e acordar sem saber que perdeu a trava:

```mermaid
sequenceDiagram
    participant A
    participant R as Redis
    participant B
    participant S as Banco

    A->>R: SET lock A NX PX 10000
    Note over A: congela
    R->>R: o prazo acaba
    B->>R: SET lock B NX PX 10000
    B->>S: escreve
    A->>S: acorda e escreve por cima
    Note over S: qual está certo?
```

Nenhuma trava com prazo impede isso, no Redis ou em qualquer outro. Quem pode impedir é **quem recebe a escrita**. Use um número que só aumenta e recuse o antigo:

```sql
update report
set total = 900, fence = 34
where id = 1 and fence < 34;
```

Se o update muda 0 linhas, alguém mais recente já escreveu. O número vem de um `INCR lock:report:fence`, depois de pegar a trava.

### Dois tipos de trava

| Se dois rodarem juntos... | Então |
|---|---|
| você só gasta trabalho em dobro | o Redis basta |
| dinheiro, estoque ou dados ficam errados | trave no próprio banco |

No segundo caso, se os dados estão no PostgreSQL, use `select ... for update`, um `unique` ou `pg_advisory_xact_lock`: a trava e os dados estão no mesmo lugar e terminam juntos.

Um Redis com réplica também não resolve: a replicação é assíncrona. Se o principal cai logo depois de dar a trava, a réplica pode dar a mesma a outro. O algoritmo Redlock usa 5 servidores independentes para isso, mas o congelamento no meio continua existindo.

### No máximo N ao mesmo tempo

Use um sorted set com o prazo de cada um:

```lua
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
redis.call('ZADD', KEYS[1], ARGV[2], ARGV[4])
return 1
```

Os argumentos são: agora, o fim do prazo, o máximo e o valor aleatório. Primeiro ele remove os vencidos, depois conta. Para soltar, `ZREM`.

## Trade-offs

- **Use uma biblioteca pronta:** Redisson em Java, `redis-py` em Python. Elas têm como renovar o prazo enquanto você trabalha.
- **Escolha o prazo pelo caso mais lento,** não pela média.
- **Às vezes a melhor trava é nenhuma.** Uma operação que pode repetir sem dano não precisa dela.

## Documentation Links

- [Josiah Carlson, "Redis in Action" (Manning, 2013), Chapter 6, "Application components in Redis," sections 6.2 "Distributed locking" and 6.3 "Counting semaphores," p. 116-133] - doc
- [Redis Documentation: Distributed Locks with Redis (Redlock algorithm, safety and liveness guarantees, analysis)](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/) - doc
- [Redis Documentation: SET command (NX, EX/PX options)](https://redis.io/docs/latest/commands/set/) - doc
- [Redis Documentation: EXPIRE command](https://redis.io/docs/latest/commands/expire/) - doc
- [Martin Kleppmann: "How to do distributed locking" (Redlock safety critique)](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html) - doc
- [antirez: "Is Redlock safe?" (response to the Kleppmann critique)](https://antirez.com/news/101) - doc
- [redis-py Documentation: Lock (built-in distributed lock context manager)](https://redis.readthedocs.io/en/stable/lock.html) - doc
