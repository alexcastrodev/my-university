---
version: 1.1
updatedAt: 2026-12-24
title: "Tipos de Dados Principais do Redis: Strings, Lists e Hashes"
summary: Strings, hashes e listas no Redis: quando usar cada um, e por que o INCR conta certo onde GET e SET perdem incrementos.
---
## Objective

O Redis guarda tudo na memória, com um nome (a chave). O que muda é o tipo do valor. Três deles resolvem a maioria dos casos: texto, hash e lista. Esta lição mostra quando usar cada um, com um erro de contagem que perdeu 366 de 500 incrementos.

## Use Cases

- Guardar uma página ou um resultado pronto por um minuto.
- Contar visualizações sem perder nenhuma.
- Guardar um objeto com campos, ou os últimos 10 itens.

## Deep Dive

Rodei tudo com Redis 8.12.

### String: um valor

```text
SET page:home "<html>..." EX 60
INCR views:home
INCRBY stock:42 -3
SET user:7:email ana@example.com NX
```

Guarda texto, número ou bytes. O `EX 60` apaga sozinho depois de 60 segundos. O `NX` só escreve se a chave não existe.

**Conte com `INCR`, nunca lendo e escrevendo.** Cinco programas somaram 100 cada um:

| Como | Esperado | Resultado |
|---|---|---|
| `GET`, soma na aplicação, `SET` | 500 | **134** |
| `INCR` | 500 | **500** |

O Redis executa um comando por vez. Dentro de um comando, ninguém entra no meio. Entre um `GET` e um `SET`, sim.

### Hash: um objeto com campos

```text
HSET user:7 name Ana city Porto
HGET user:7 city
HINCRBY user:7 logins 1
HEXPIRE user:7 600 FIELDS 1 code
```

Você lê ou muda um campo sem tocar nos outros. O `HEXPIRE` dá um prazo a **um campo**: aqui o código expira, e o nome fica.

Hash ou texto JSON em uma string? Com 1 milhão de usuários de três campos, a memória foi a mesma: **89 MB** nos dois. Escolha pelo uso:

- você muda ou lê campos separados: hash;
- você sempre lê e escreve o objeto inteiro: string com JSON, mais simples.

### Lista: uma fila com duas pontas

```text
RPUSH recent:7 product:42
LTRIM recent:7 -10 -1
LRANGE recent:7 0 -1
```

Aqui, os últimos 10 produtos vistos. Colocar e tirar nas pontas é instantâneo, seja qual for o tamanho. No meio, não: com 1 milhão de itens, um `LREM` que procura um valor levou **8 ms**, e ninguém mais foi atendido nesse tempo.

### Escolha

| Você precisa de | Tipo |
|---|---|
| Um valor pronto, um contador | string |
| Um objeto com campos | hash |
| Os mais recentes, uma fila simples | lista |
| Itens sem repetição, ranking | set e sorted set (veja `redis-advanced-data-types-sets-sortedsets-bitmaps-hyperloglog`) |

### Nomes e prazos

Use um padrão, como `tipo:id:detalhe`. E coloque um prazo em tudo o que é cache. Uma chave sem prazo fica até alguém apagar, e memória é o espaço mais caro que você tem.

Para procurar chaves, não use `KEYS`: com 3 milhões, ele travou o servidor por **130 ms**. O `SCAN` vai em pedaços pequenos, e nenhum comando passou de 1 ms.

## Trade-offs

- **Um valor enorme trava todo mundo.** Prefira muitas chaves pequenas a uma de 50 MB.
- **O `SET` apaga o prazo anterior.** Use `KEEPTTL` quando quiser mudar só o valor.
- **Não é o seu banco principal,** a menos que você o configure para isso (veja `redis-persistence-rdb-vs-aof`).

## Documentation Links

- [Carlos Da Silva, Marc Bächinger, "Redis Essentials" (Packt Publishing, 2015), Chapter 1, "Getting Started" ("Redis data types": Strings, Lists, Hashes), p. 9-26](https://www.packtpub.com/en-us/product/redis-essentials-9781784392451) - doc
- [Josiah L. Carlson, "Redis in Action" (Manning Publications, 2013), Section 1.2, "What Redis data structures look like", p. 7-15](https://www.manning.com/books/redis-in-action) - doc
- [Josiah L. Carlson, "Redis in Action" (Manning Publications, 2013), Chapter 3, "Commands in Redis", Sections 3.1 Strings, 3.2 Lists, 3.4 Hashes, p. 40-51](https://www.manning.com/books/redis-in-action) - doc
- [Redis Documentation: Strings](https://redis.io/docs/latest/develop/data-types/strings/) - doc
- [Redis Documentation: Lists](https://redis.io/docs/latest/develop/data-types/lists/) - doc
- [Redis Documentation: Hashes](https://redis.io/docs/latest/develop/data-types/hashes/) - doc
- [Redis Documentation: OBJECT ENCODING (ziplist to listpack rename, Redis 7.0)](https://redis.io/docs/latest/commands/object-encoding/) - doc
- [Redis Documentation: SET / GET / INCR / INCRBY](https://redis.io/docs/latest/commands/set/) - doc
- [Redis Documentation: LPUSH / RPUSH / LPOP / RPOP / LRANGE](https://redis.io/docs/latest/commands/lrange/) - doc
- [Redis Documentation: HSET / HGET / HGETALL](https://redis.io/docs/latest/commands/hgetall/) - doc
