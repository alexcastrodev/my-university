---
version: 1.1
updatedAt: 2026-12-24
title: "Persistência no Redis: RDB versus AOF"
summary: O que o Redis perde quando o processo morre em cada configuração, com RDB e AOF testados, e qual ligar.
---
## Objective

Iniciei a imagem oficial do Redis, gravei 1.870 chaves e matei o processo. Quando ele voltou, havia **zero**. Não é um defeito: é a configuração padrão. Esta lição mostra os dois jeitos de salvar no disco, o que cada um perde e qual ligar.

## Use Cases

- Decidir se o seu Redis pode perder dados.
- Configurar a persistência antes de ir para produção.
- Entender uma pausa na hora de salvar.

## Deep Dive

Rodei tudo com Redis 8.12.

```mermaid
flowchart LR
    W["escrita"] --> M[("memória")]
    M -->|"uma foto, de vez em quando (RDB)"| R["dump.rdb"]
    M -->|"cada escrita (AOF)"| F["appendonlydir"]
    R --> S["disco"]
    F --> S
    S -.-> N["volta com os dados"]
```

### O que sobra depois de matar o processo

Gravei por 4 segundos, matei com `docker kill` e iniciei de novo com o mesmo volume:

| Configuração | Gravadas | Sobraram |
|---|---|---|
| Padrão (só fotos) | 1.870 | **0** |
| `appendonly yes` | 2.117 | 2.117 |
| `appendonly yes`, `appendfsync always` | 1.645 | 1.645 |

Por padrão, a foto só é tirada depois de 1 hora com 1 mudança, 5 minutos com 100, ou 1 minuto com 10.000. Não cheguei a nenhum deles. Uma parada normal (`docker stop`) salva antes de sair, e por isso o problema fica escondido até a primeira falha de verdade.

### Ligue o AOF

```ini
appendonly yes
appendfsync everysec
```

Cada escrita vai para um arquivo. O `everysec` a envia ao disco uma vez por segundo:

- o **processo** morre: nada se perdeu no meu teste, porque o sistema operacional já tinha os dados;
- a **máquina** fica sem energia: você pode perder cerca de 1 segundo.

### Quanto custa?

| | `SET` por segundo |
|---|---|
| Sem salvar nada | 185.000 |
| `everysec` | 192.000 |
| `always` | **43.000** |

O `everysec` não fez diferença neste teste. O `always` espera o disco a cada grupo de escritas: use só se um segundo é inaceitável, e nesse caso pense se o Redis é o lugar certo.

### E a foto (RDB)?

Ela é boa para **backup**: um arquivo compacto, fácil de copiar. Com 5 milhões de chaves (351 MB), levou 1 segundo e ocupou 108 MB.

Para tirá-la, o Redis faz uma cópia do processo (`fork`). Nesse instante ele para: 3,7 ms no meu teste. Com dezenas de GB, essa pausa cresce, e ele também precisa de memória livre, porque tudo o que muda durante a foto é duplicado.

Deixe os dois ligados: o AOF para não perder, a foto para copiar para outro lugar:

```bash
redis-cli BGSAVE
redis-cli LASTSAVE
```

### Dois erros com Docker

- **Sem um volume em `/data`,** tudo se perde ao remover o container, com qualquer configuração.
- **Ligar o AOF editando o arquivo e reiniciando,** em um servidor que tem dados só na foto, **o iniciou com 0 chaves** no meu teste. Ligue com ele rodando, e só depois grave no arquivo. Assim, as 3 chaves continuaram lá:

```bash
redis-cli CONFIG SET appendonly yes
redis-cli CONFIG REWRITE
```

## Trade-offs

- **Se é só um cache, desligue tudo** (`save ""`). É mais simples e evita as pausas.
- **Uma réplica não substitui isso.** Um `FLUSHALL` também chega lá.
- **Teste a volta.** Mate o processo em um ambiente de testes e conte as chaves.

## Documentation Links

- [Da Silva, Cassela, Nugraha, Yaramada, "Redis Essentials" (Packt Publishing, 2015), Chapter 8, "Scaling Redis (Beyond a Single Instance)," section "Persistence" (RDB, AOF, RDB versus AOF), p. 141-146] - doc
- [Josiah Carlson, "Redis in Action" (Manning, 2013), Chapter 4, "Keeping data safe and ensuring performance," section 4.1 "Persistence options," p. 64-70] - doc
- [Redis Documentation: Redis persistence (RDB, AOF, Multi Part AOF, BACKUP command family)](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/) - doc
- [Redis Documentation: SAVE command](https://redis.io/docs/latest/commands/save/) - doc
- [Redis Documentation: BGSAVE command](https://redis.io/docs/latest/commands/bgsave/) - doc
- [Redis Documentation: BGREWRITEAOF command](https://redis.io/docs/latest/commands/bgrewriteaof/) - doc
- [Redis Documentation: Redis configuration (save, appendonly, appendfsync directives)](https://redis.io/docs/latest/operate/oss_and_stack/management/config/) - doc
- [antirez: "Redis persistence demystified"](http://oldblog.antirez.com/post/redis-persistence-demystified.html) - doc
