---
version: 1.1
updatedAt: 2026-12-24
title: "Redis Pub/Sub: Canais, Padrões e Semântica de Mensageria"
summary: O Pub/Sub só entrega a quem está ouvindo naquele instante: o que se perde, os bons usos e quando trocar por um stream.
---
## Objective

O Pub/Sub entrega uma mensagem a quem está ouvindo **naquele instante** e não guarda nada. Se o programa estava reiniciando, ele nunca vai saber. Esta lição mostra exatamente o que se perde, para que ele é excelente e o que usar quando você não pode perder.

## Use Cases

- Avisar todos os servidores para limpar um cache local.
- Levar uma mensagem de um servidor web aos usuários conectados em outro.
- Decidir entre Pub/Sub, streams e listas.

## Deep Dive

Rodei tudo com Redis 8.12.

```text
SUBSCRIBE news
PUBLISH news "new article"
```

```mermaid
sequenceDiagram
    participant P as Quem publica
    participant R as Redis
    participant S as Quem ouve

    P->>R: PUBLISH news "1"
    R-->>P: 0 (ninguém estava ouvindo)
    S->>R: SUBSCRIBE news
    P->>R: PUBLISH news "2"
    R->>S: "2"
    S--xR: a conexão cai
    P->>R: PUBLISH news "3"
    Note over S: nunca recebe a 1 nem a 3
```

### O que verifiquei

| Situação | Resposta do `PUBLISH` | Recebeu? |
|---|---|---|
| Ninguém ouvindo | 0 | não |
| Um ouvindo | 1 | sim |
| Ele desconectou, e conectou de novo depois | 0 | **não, nem depois** |

O número da resposta diz quantos receberam, e não diz que eles **processaram**. Se quem ouve quebra no meio, a mensagem se foi.

### Quem é lento é desconectado

As mensagens esperam na memória do servidor. Se alguém acumula mais de 32 MB, ou 8 MB por 60 segundos, o Redis fecha a conexão dele:

```text
CONFIG GET client-output-buffer-limit
```

Então, ao receber, só coloque em uma fila interna e processe fora. E, depois de cada reconexão, suponha que algo se perdeu: leia o estado completo de novo.

### Três bons usos

- **Limpar um cache local** em todos os servidores. Se um perde o aviso, o prazo curto do cache corrige.
- **WebSocket com vários servidores:** cada um assina e repassa aos próprios usuários.
- **"Tem algo novo, vá olhar":** o aviso vai pelo Pub/Sub, e o dado fica no banco. Se o aviso se perde, uma verificação a cada minuto recupera.

O último padrão é o mais útil: a mensagem pode se perder, porque não é a única cópia.

### Avisos do próprio Redis

Ele pode publicar quando uma chave expira:

```text
CONFIG SET notify-keyspace-events Ex
PSUBSCRIBE __keyevent@0__:expired
```

Funciona, mas é o mesmo Pub/Sub: quem estava desligado não recebe. E o aviso sai quando o Redis **remove** a chave, o que pode ser depois do prazo. Não use para cobrar um pagamento ou cancelar um pedido.

### Em um cluster

O `PUBLISH` vai para todos os servidores do cluster, e isso limita o crescimento. O `SPUBLISH` e o `SSUBSCRIBE` mantêm a mensagem só na parte responsável por aquele canal.

### Escolha

| | Pub/Sub | Stream | Lista |
|---|---|---|---|
| Quem estava desligado recebe depois | não | sim | sim |
| Vários recebem a mesma | sim | sim, um grupo para cada | não |
| Confirma que processou | não | sim | não |

## Trade-offs

- **Se perder uma mensagem importa, use um stream** (veja `redis-streams`).
- **Não guarda histórico** para investigar um problema depois.
- **Ouvir ocupa uma conexão.** Use uma só para isso, separada do pool dos comandos.

## Documentation Links

- [Maxwell Dayvson Da Silva & Hugo Lopes Tavares, "Redis Essentials" (Packt Publishing, 2015), Chapter 4, "Commands (Where the Wild Things Are)," section "Pub/Sub," p. 77-80] - doc
- [Josiah Carlson, "Redis in Action" (Manning, 2013), Chapter 3, "Commands in Redis," section 3.6 "Publish/subscribe," p. 54-56] - doc
- [Redis Documentation: Redis Pub/sub](https://redis.io/docs/latest/develop/pubsub/) - doc
- [Redis Documentation: SUBSCRIBE](https://redis.io/docs/latest/commands/subscribe/) - doc
- [Redis Documentation: PUBLISH](https://redis.io/docs/latest/commands/publish/) - doc
- [Redis Documentation: PSUBSCRIBE](https://redis.io/docs/latest/commands/psubscribe/) - doc
- [Redis Documentation: PUBSUB](https://redis.io/docs/latest/commands/pubsub/) - doc
- [Redis Documentation: SSUBSCRIBE (Sharded Pub/Sub)](https://redis.io/docs/latest/commands/ssubscribe/) - doc
- [Redis Documentation: SPUBLISH (Sharded Pub/Sub)](https://redis.io/docs/latest/commands/spublish/) - doc
