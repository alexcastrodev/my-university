---
version: 1.0
updatedAt: 2026-12-23
title: "Server-Sent Events com SseEmitter"
summary: "Enviar novidades ao navegador por HTTP comum. Um só cliente que parou de ler travou a publicação por 60 segundos; com uma fila por cliente, a pior publicação levou 6 ms. E como retomar de onde parou."
---
## Objective

Enviar novidades do servidor ao navegador na hora em que acontecem, por HTTP comum. **Server-Sent Events** (SSE) é uma resposta que não termina. O navegador reconecta sozinho e diz onde parou. No Spring MVC, a classe é `SseEmitter`.

## Use Cases

- O status de um pedido, uma barra de progresso, notificações.
- A resposta de um modelo de linguagem, palavra por palavra.
- Substituir uma página que pergunta "tem novidade?" a cada 3 segundos.

## Deep Dive

### O que passa na rede

```
HTTP/1.1 200
Content-Type: text/event-stream

id:1
event:order
data: paid

id:2
event:order
data: shipped
```

É texto. Cada evento termina com uma linha em branco. No navegador:

```js
const source = new EventSource('/orders/events');
source.addEventListener('order', e => show(e.data));
```

Se a conexão cai, o `EventSource` abre outra e envia o último id recebido no cabeçalho `Last-Event-ID`.

### SSE, WebSocket ou polling

| | Polling | SSE | WebSocket |
|---|---|---|---|
| Direção | o navegador pergunta | do servidor ao navegador | as duas |
| Protocolo | HTTP | HTTP | próprio, depois de uma requisição HTTP |
| Reconecta sozinho | não se aplica | sim | não, você escreve |
| Binário | sim | não, só texto | sim |

Se o navegador só precisa **receber**, SSE é o mais simples. Para enviar, ele usa um `POST` normal.

### A versão que parece funcionar

```java
private final Set<SseEmitter> clients = ConcurrentHashMap.newKeySet();

void publish(Event e) throws IOException {
    for (var client : clients)
        client.send(SseEmitter.event().id(Long.toString(e.id())).name("order").data(e.data()));
}
```

Com 500 conexões abertas e o Tomcat limitado a 20 threads, funcionou: as 500 receberam o evento. A conexão aberta não segura uma thread, porque o `SseEmitter` usa o processamento assíncrono de Servlet.

Agora, um cliente que abre a conexão e **para de ler**: um celular sem sinal, uma aba suspensa. Os buffers da rede absorvem os primeiros eventos. Com eventos de 7 KB, a publicação número 392 levou **60 segundos**. Nesse tempo ninguém recebeu nada, porque `send` escreve na thread de quem publica.

### Uma fila por cliente

```java
class Client {
    final SseEmitter emitter = new SseEmitter(0L);                        // sem limite de tempo
    final BlockingQueue<Event> queue = new ArrayBlockingQueue<>(200);
    final Thread writer = Thread.ofVirtual().unstarted(this::write);

    void offer(Event e) {                                                 // nunca espera
        if (!queue.offer(e)) { clients.remove(this); writer.interrupt(); }
    }

    void write() {
        try {
            while (true) {
                var e = queue.poll(15, TimeUnit.SECONDS);
                emitter.send(e == null ? SseEmitter.event().comment("ping")
                    : SseEmitter.event().id(Long.toString(e.id())).name("order").data(e.data()));
            }
        } catch (IOException | IllegalStateException | InterruptedException x) {
            emitter.completeWithError(x);
        } finally { clients.remove(this); }
    }
}
```

Repetindo o teste, com um cliente que lê e um que não lê:

| | Direto | Com fila |
|---|---|---|
| Publicação mais lenta | 60 s | 6 ms |
| O cliente bom recebeu | esperou pelo lento | os 900 eventos |

Quando a fila de 200 enche, o cliente lento é retirado. Quando volta, ele pede o que falta, desde que o servidor ainda guarde. A thread virtual dele, porém, só terminou 60 segundos depois, quando o Tomcat desistiu de escrever. O `interrupt` não solta uma escrita em andamento. Ele serve para a thread parar assim que essa escrita terminar.

### Retomando de onde parou

```java
@GetMapping(path = "/orders/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
synchronized SseEmitter events(@RequestHeader(name = "Last-Event-ID", required = false) Long lastId) {
    var client = new Client();
    if (lastId != null)
        for (var e : recent) if (e.id() > lastId) client.offer(e);
    clients.add(client);
    client.writer.start();
    return client.emitter;
}
```

O `synchronized`, também em `publish`, evita que um evento se perca entre ler `recent` e entrar na lista. Se o id é mais antigo do que o que você guarda, envie um evento que mande a página recarregar tudo.

### O servidor não sabe que o cliente saiu

Depois que o cliente fechou a conexão, o servidor ainda o contava, e o primeiro evento foi enviado sem erro. Só o segundo falhou. É por isso que há um `ping` a cada 15 segundos: sem eventos, as conexões mortas ficariam ali para sempre. Ele também evita que um proxy feche a conexão por estar parada.

### Em produção

- **Proxy**: o nginx acumula a resposta por padrão, e os eventos chegam todos juntos. Responda com o cabeçalho `X-Accel-Buffering: no`, ou desligue `proxy_buffering` nessa rota.
- **Mais de uma instância**: o evento nasce em uma, e o cliente está ligado a outra. Distribua com Redis, um broker de mensagens ou `LISTEN/NOTIFY` do PostgreSQL. A lista `recent` também precisa sair da memória.
- **HTTP/1.1**: o navegador abre no máximo 6 conexões por domínio, e cada aba gasta uma. Com HTTP/2 isso deixa de ser um problema.
- **Login**: o `EventSource` não envia cabeçalhos próprios. Use um cookie, não um token na URL, que acaba nos logs.
- **Deploy**: todos os clientes caem e voltam juntos. O campo `retry:`, com um valor aleatório para cada um, espalha a volta.

## Trade-offs

- **É uma só direção.** Para um jogo ou edição simultânea, use WebSocket.
- **Cada cliente ocupa memória no servidor**: uma conexão, uma fila e uma thread, ainda que virtual. Coloque um limite por usuário.
- **Não garante a entrega.** O navegador não confirma que processou o evento. O que não pode se perder precisa estar no banco, e o SSE só avisa "há novidade".
- **Para uma atualização por minuto, polling basta**, e é bem mais simples de operar.
- **Se a aplicação já é reativa**, um `Flux<ServerSentEvent<T>>` do WebFlux faz o mesmo e já lida com o cliente lento (veja `spring-webflux-reactive-controllers`).

## Documentation Links

- [Spring Framework: Asynchronous Requests](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-async.html) - doc
- [HTML Standard: Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html) - doc
