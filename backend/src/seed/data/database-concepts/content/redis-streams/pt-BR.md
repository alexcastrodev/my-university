---
version: 1.1
updatedAt: 2026-12-24
title: "Redis Streams: Logs Append-Only e Consumer Groups"
summary: Filas com Redis Streams: grupos, confirmação, a recuperação de um consumidor morto e o limite que impede o crescimento sem fim.
---
## Objective

Um stream é uma fila que guarda as mensagens, entrega cada uma a um membro do grupo e lembra quem ainda não confirmou. Se um consumidor morre, outro recupera as mensagens dele. Esta lição provoca essa morte e mostra uma armadilha que faz o stream crescer sem limite.

## Use Cases

- Processar pedidos com vários consumidores sem perder nenhum.
- Entregar o mesmo evento a dois sistemas diferentes.
- Recuperar as mensagens de um consumidor que morreu.

## Deep Dive

Rodei tudo com Redis 8.12.

```mermaid
flowchart LR
    P["Aplicação"] -->|XADD| S[("stream orders")]
    S -->|XREADGROUP| A1["Cobrança 1"]
    S -->|XREADGROUP| A2["Cobrança 2"]
    S -->|XREADGROUP| E1["Envio"]
    A1 -.->|"XACK"| S
    A1 --x X["morre sem confirmar"]
    X -.->|XAUTOCLAIM| A2
```

### Os quatro comandos

```text
XGROUP CREATE orders billing 0 MKSTREAM
XADD orders * id 1 total 90
XREADGROUP GROUP billing c1 COUNT 10 BLOCK 5000 STREAMS orders >
XACK orders billing 1798090942576-0
```

- O `XADD` coloca, e o `*` cria o id com a hora.
- O `>` pede mensagens que ninguém do grupo recebeu ainda.
- O `XACK` diz "terminei". Só então a mensagem sai da lista de pendentes.

Cada **grupo** recebe tudo. Dentro do grupo, cada mensagem vai para um consumidor só.

### Um consumidor morre

Havia 3 mensagens. O `c1` recebeu 2 e morreu sem confirmar. Depois, o `c2` pediu novas com `>` e recebeu **só a terceira**. As duas do `c1` não se perderam, mas ninguém vai processá-las sozinho:

```text
XPENDING orders billing
XAUTOCLAIM orders billing c2 60000 0
```

O `XAUTOCLAIM` passa para o `c2` tudo o que está parado há mais de 60 segundos. No meu teste, ele recebeu as duas com os dados. **Rode isso de tempos em tempos**, ou as mensagens de um consumidor morto ficam lá para sempre.

Desde a versão 8.4, um comando faz as duas coisas, as antigas e as novas:

```text
XREADGROUP GROUP billing c2 CLAIM 60000 COUNT 10 STREAMS orders >
```

### Cada mensagem pode chegar duas vezes

Se o consumidor cobrou o cliente e morreu **antes** do `XACK`, outro vai cobrar de novo. O stream garante "pelo menos uma vez". Salve o id do pedido na mesma transação da cobrança, com um `unique`, e ignore o repetido.

E conte as tentativas: `XPENDING orders billing - + 10` mostra quantas vezes cada uma foi entregue. Depois de 5, leve para outro stream e avise alguém. Senão, uma mensagem com erro volta para sempre.

### Confirmar não apaga

O `XACK` só tira a mensagem da lista de pendentes. **O stream continua crescendo.** Com 100.000 mensagens pequenas, já era 1,2 MB. Limite ao colocar:

```text
XADD orders MAXLEN ~ 100000 * id 2 total 50
```

O `~` deixa o Redis cortar em blocos inteiros, mais rápido. Mas cada comando corta só uma parte: com 100.000 mensagens e um limite de 1.000, o primeiro `XADD` deixou **90.001**. Ele chega ao limite depois de algumas escritas.

Cuidado: o limite também apaga mensagens **ainda não processadas**. Escolha um tamanho para muitas horas de atraso.

### Compare

| | Stream do Redis | Kafka ou RabbitMQ |
|---|---|---|
| Você já tem o Redis | nada novo para manter | mais um sistema |
| Volume | o que cabe na memória | disco, dias ou meses |
| Perda em uma falha | depende da sua persistência | feitos para não perder |

## Trade-offs

- **Ligue o AOF.** Sem ele, matar o processo leva a fila inteira (veja `redis-persistence-rdb-vs-aof`).
- **A ordem só é garantida com um consumidor.** Com vários, a segunda pode terminar antes.
- **Dê nomes fixos aos consumidores.** Com um nome aleatório a cada início, os antigos se acumulam no grupo.

## Documentation Links

- [Redis Documentation: Redis Streams](https://redis.io/docs/latest/develop/data-types/streams/) - doc
- [Redis Documentation: XADD](https://redis.io/docs/latest/commands/xadd/) - doc
- [Redis Documentation: XREAD](https://redis.io/docs/latest/commands/xread/) - doc
- [Redis Documentation: XGROUP CREATE](https://redis.io/docs/latest/commands/xgroup-create/) - doc
- [Redis Documentation: XREADGROUP](https://redis.io/docs/latest/commands/xreadgroup/) - doc
- [Redis Documentation: XACK](https://redis.io/docs/latest/commands/xack/) - doc
- [Redis Documentation: XPENDING](https://redis.io/docs/latest/commands/xpending/) - doc
- [Redis Documentation: XCLAIM](https://redis.io/docs/latest/commands/xclaim/) - doc
- [Redis Documentation: XAUTOCLAIM](https://redis.io/docs/latest/commands/xautoclaim/) - doc
- [Redis Documentation: Pub/Sub (delivery semantics)](https://redis.io/docs/latest/develop/pubsub/) - doc
