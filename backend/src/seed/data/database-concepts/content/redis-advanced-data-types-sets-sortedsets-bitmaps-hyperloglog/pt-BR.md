---
version: 1.1
updatedAt: 2026-12-24
title: "Tipos de Dados Avançados do Redis: Sets, Sorted Sets, Bitmaps e HyperLogLog"
summary: Sets, sorted sets, bitmaps e HyperLogLog: contar 1 milhão de visitantes em 32 MB ou em 14 kB, e rankings em microssegundos.
---
## Objective

"Quantas pessoas diferentes visitaram hoje?" Com 1 milhão de visitantes, a resposta pode ocupar 32 MB ou 14 kB, dependendo do tipo que você escolhe. Esta lição compara quatro tipos que respondem perguntas sobre grupos: set, sorted set, bitmap e HyperLogLog.

## Use Cases

- Saber quem curtiu algo, sem repetição.
- Fazer um ranking que muda a cada jogada.
- Contar visitantes únicos com pouca memória.

## Deep Dive

Rodei tudo com Redis 8.12.

### Set: sem repetição

```text
SADD post:9:likes user:7
SISMEMBER post:9:likes user:7
SCARD post:9:likes
SINTER user:7:follows user:8:follows
```

Colocar o mesmo duas vezes não muda nada. O `SINTER` dá quem está nos dois grupos: aqui, as pessoas que os dois seguem. Em grupos muito grandes, as operações entre sets travam o servidor; se você só quer o número, o `SINTERCARD` aceita um `LIMIT`.

### Sorted set: cada um com uma pontuação

```text
ZADD ranking 1500 ana 1720 bia
ZINCRBY ranking 50 ana
ZRANGE ranking 0 9 REV WITHSCORES
ZREVRANK ranking ana WITHSCORE
```

Os itens estão sempre em ordem. Com **1 milhão** de jogadores, achar a posição de alguém levou 13 microssegundos, e os dez primeiros, 9. Em SQL, a posição exige contar todos os que estão acima.

A pontuação pode ser uma **data**, e isso abre outros usos:

```text
ZADD events 1766534400 event:1
ZRANGE events 1766530000 1766540000 BYSCORE LIMIT 0 100
ZREMRANGEBYSCORE events 0 1766500000
```

São os eventos de um período, e a limpeza dos antigos. As filas atrasadas e o limite de pedidos funcionam assim.

### Bitmap: sim ou não por número

```text
SETBIT active:2026-12-24 7 1
BITCOUNT active:2026-12-24
```

Usa um bit por usuário, na posição do id. É muito pequeno, mas só se os ids forem pequenos e em sequência: um único usuário com id 4 bilhões faz o Redis reservar **512 MB**. Com UUID, não funciona.

### HyperLogLog: só o número aproximado

```text
PFADD visits:2026-12-24 user:7
PFCOUNT visits:2026-12-24
PFMERGE visits:week visits:2026-12-23 visits:2026-12-24
```

### A mesma contagem, quatro tamanhos

Coloquei 1 milhão de usuários diferentes em cada um:

| | Memória | Resposta | Diz quem? |
|---|---|---|---|
| Set | 32 MB | 1.000.000 | sim |
| Sorted set | 23 MB | 1.000.000 | sim, com pontuação |
| Bitmap | 128 kB | 1.000.000 | sim, só com ids numéricos |
| HyperLogLog | **14 kB** | 1.005.024 | não |

O erro do HyperLogLog foi de 0,5% (a documentação dá um erro padrão de 0,81%), e o tamanho não cresce mais, nem com bilhões.

## Trade-offs

- **Para um site pequeno, use um set.** A economia só importa com muitos usuários ou muitos dias.
- **Não use HyperLogLog para cobrar alguém.** É uma estimativa.
- **No empate, o sorted set ordena pelo nome.** Se o primeiro a chegar deve ganhar, inclua a hora na pontuação.

## Documentation Links

- [Maxwell Dayvson Da Silva and Hugo Lopes Tavares, "Redis Essentials" (Packt Publishing, 2015), Chapter 2, "Advanced Data Types (Earning a Black Belt)," p. 27-53](https://www.packtpub.com/product/redis-essentials/9781784392451) - doc
- [Josiah L. Carlson, "Redis in Action" (Manning Publications, 2013), Chapter 3, "Commands in Redis," sections 3.3 Sets and 3.5 Sorted sets, p. 46-54](https://www.manning.com/books/redis-in-action) - doc
- [Redis Documentation: Sets](https://redis.io/docs/latest/develop/data-types/sets/) - doc
- [Redis Documentation: Sorted sets](https://redis.io/docs/latest/develop/data-types/sorted-sets/) - doc
- [Redis Documentation: Bitmaps](https://redis.io/docs/latest/develop/data-types/bitmaps/) - doc
- [Redis Documentation: HyperLogLog](https://redis.io/docs/latest/develop/data-types/probabilistic/hyperloglogs/) - doc
- [Redis Documentation: SINTERCARD](https://redis.io/docs/latest/commands/sintercard/) - doc
- [Redis Documentation: Bloom filter](https://redis.io/docs/latest/develop/data-types/probabilistic/bloom-filter/) - doc
- [Redis Documentation: Cuckoo filter](https://redis.io/docs/latest/develop/data-types/probabilistic/cuckoo-filter/) - doc
- [Redis Open Source 8.0 release notes](https://redis.io/docs/latest/operate/oss_and_stack/stack-with-enterprise/release-notes/redisce/redisos-8.0-release-notes/) - doc
