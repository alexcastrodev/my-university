---
version: 1.1
updatedAt: 2026-12-24
title: "Redis Functions: Substituindo Scripting Lua Ad Hoc"
summary: Functions do Redis contra o EVAL: onde o código mora, o que some ao reiniciar e qual usar.
---
## Objective

Um script faz o Redis ler, decidir e escrever sem ninguém entrar no meio. Há dois jeitos: enviar o código da aplicação (`EVAL`), ou instalá-lo no servidor com um nome (functions). Esta lição compara os dois e mostra por que o primeiro pode sumir a qualquer momento.

## Use Cases

- Vender de um estoque sem ficar abaixo de zero.
- Compartilhar a mesma regra entre aplicações em linguagens diferentes.
- Descobrir por que um script "sumiu" do servidor.

## Deep Dive

Rodei tudo com Redis 8.12.

### Uma function

```lua
#!lua name=shop

redis.register_function('sell', function(keys, args)
  local stock = tonumber(redis.call('GET', keys[1]) or '0')
  local amount = tonumber(args[1])
  if stock < amount then
    return redis.error_reply('NO_STOCK')
  end
  return redis.call('DECRBY', keys[1], amount)
end)
```

Instale e chame pelo nome:

```bash
cat shop.lua | redis-cli -x FUNCTION LOAD REPLACE
redis-cli SET stock:42 5
redis-cli FCALL sell 1 stock:42 3
redis-cli FCALL sell 1 stock:42 3
```

A primeira venda deixou 2. A segunda respondeu `NO_STOCK` e não mudou nada. O `1` diz quantos dos argumentos são chaves. Passe sempre as chaves assim, e nunca monte o nome dentro do código: em um cluster, o Redis precisa conhecê-las antes.

### `EVAL` contra function

| | `EVAL` / `EVALSHA` | Function |
|---|---|---|
| Onde o código mora | em cada aplicação | no servidor |
| Depois de reiniciar | **perdido** | salvo, e vai para as réplicas |
| Chamado por | texto, ou um hash | nome |
| Atualização | automática, junto com a aplicação | `FUNCTION LOAD REPLACE` |

O `EVALSHA` envia só o hash, para economizar rede. Mas o servidor pode esquecer o script. Rodei um `SCRIPT FLUSH`, que equivale a reiniciar:

```text
NOSCRIPT No matching script. Please use EVAL.
```

O código precisa esperar esse erro e enviar o texto inteiro. Boas bibliotecas de cliente já fazem isso. A function continuou lá, mesmo depois de um `FLUSHALL`.

### Instale com cuidado

- Sem o `REPLACE`, instalar de novo dá erro: `Library 'shop' already exists`.
- Instale no deploy, como uma migração de banco, com o arquivo no Git.
- Duas versões da aplicação podem estar rodando ao mesmo tempo. Se você muda os argumentos, crie um nome novo, `sell_v2`.

### Um script lento trava todo mundo

Rodei um com um laço sem fim. Os outros clientes receberam:

```text
BUSY Redis is busy running a script. You can only call SCRIPT KILL or SHUTDOWN NOSAVE.
```

O `SCRIPT KILL` resolveu, porque ele ainda não tinha escrito nada. Se tivesse, a única saída seria desligar o servidor sem salvar. Então: poucos comandos, nenhum laço grande, e nada que cresça com os dados.

### Qual usar

- **Nenhum:** um comando pronto resolve. `INCR`, `SET ... NX`, `SET ... IFEQ`.
- **`EVAL`:** uma aplicação usa o script, e ele mora junto com o código. É o mais simples.
- **Function:** várias aplicações usam a mesma regra.

## Trade-offs

- **Regras de negócio no Redis são difíceis de testar.** Deixe lá só o que precisa ser atômico.
- **Em um cluster, instale em cada principal.** As functions não se espalham sozinhas entre eles.
- **Ele não desfaz.** Se o script falha no meio, o que já escreveu continua lá. Confira tudo antes de escrever.

## Documentation Links

- [Maxwell Dayvson Da Silva et al., "Redis Essentials" (Packt, 2015), Chapter 4, "Commands (Where the Wild Things Are)," "Scripting" and "Redis meets Lua," p. 86-90] - doc
- [Josiah Carlson, "Redis in Action" (Manning, 2013), Chapter 11, "Scripting Redis with Lua," section 11.1 "Adding functionality without writing C," p. 250-254] - doc
- [Redis Documentation: Introduction to Redis Functions (motivation, libraries, FUNCTION LOAD, flags, cluster propagation)](https://redis.io/docs/latest/develop/programmability/functions-intro/) - doc
- [Redis Documentation: FUNCTION LOAD command](https://redis.io/docs/latest/commands/function-load/) - doc
- [Redis Documentation: FCALL command](https://redis.io/docs/latest/commands/fcall/) - doc
- [Redis Documentation: FCALL_RO command](https://redis.io/docs/latest/commands/fcall_ro/) - doc
- [Redis Documentation: Introduction to Eval Scripts (EVAL, EVALSHA, SCRIPT LOAD)](https://redis.io/docs/latest/develop/programmability/eval-intro/) - doc
