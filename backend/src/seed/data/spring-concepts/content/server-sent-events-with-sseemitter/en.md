---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Send news from the server to the browser as it happens, over ordinary HTTP. **Server-Sent Events** (SSE) is a response that does not end. The browser reconnects by itself and says where it stopped. In Spring MVC, the class is `SseEmitter`.

## Use Cases

- The status of an order, a progress bar, notifications.
- The answer of a language model, word by word.
- Replacing a page that asks "is there anything new?" every 3 seconds.

## Deep Dive

### What travels on the network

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

It is text. Each event ends with a blank line. In the browser:

```js
const source = new EventSource('/orders/events');
source.addEventListener('order', e => show(e.data));
```

If the connection drops, `EventSource` opens another and sends the last id received in the header `Last-Event-ID`.

### SSE, WebSocket or polling

| | Polling | SSE | WebSocket |
|---|---|---|---|
| Direction | browser asks | server to browser | both |
| Protocol | HTTP | HTTP | its own, after an HTTP request |
| Reconnects by itself | not applicable | yes | no, you write it |
| Binary | yes | no, only text | yes |

If the browser only needs to **receive**, SSE is the simplest. To send, it uses a normal `POST`.

### The version that seems to work

```java
private final Set<SseEmitter> clients = ConcurrentHashMap.newKeySet();

void publish(Event e) throws IOException {
    for (var client : clients)
        client.send(SseEmitter.event().id(Long.toString(e.id())).name("order").data(e.data()));
}
```

With 500 connections open and Tomcat limited to 20 threads, it worked: all 500 received the event. The open connection does not hold a thread, because `SseEmitter` uses asynchronous Servlet processing.

Now, a client that opens the connection and **stops reading**: a cell phone without signal, a suspended tab. The network buffers absorb the first events. With events of 7 KB, publication number 392 took **60 seconds**. During that time nobody received anything, because `send` writes on the thread of the one publishing.

### One queue per client

```java
class Client {
    final SseEmitter emitter = new SseEmitter(0L);                        // no time limit
    final BlockingQueue<Event> queue = new ArrayBlockingQueue<>(200);
    final Thread writer = Thread.ofVirtual().unstarted(this::write);

    void offer(Event e) {                                                 // never waits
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

Repeating the test, with one client that reads and one that does not:

| | Direct | With a queue |
|---|---|---|
| Slowest publication | 60 s | 6 ms |
| The good client received | waited for the slow one | all 900 events |

When the queue of 200 fills up, the slow client is removed. When it comes back, it asks for what is missing, as long as the server still keeps it. Its virtual thread, however, only ended 60 seconds later, when Tomcat gave up writing. The `interrupt` does not release a write in progress. It is for the thread to stop as soon as that write ends.

### Resuming from where it stopped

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

The `synchronized`, also in `publish`, prevents an event from getting lost between reading `recent` and entering the list. If the id is older than what you keep, send an event that tells the page to reload everything.

### The server does not know that the client left

After the client closed the connection, the server still counted it, and the first event was sent without an error. Only the second one failed. That is why there is a `ping` every 15 seconds: without events, the dead connections would stay there forever. It also prevents a proxy from closing the connection for being idle.

### In production

- **Proxy**: nginx accumulates the response by default, and the events arrive all together. Respond with the header `X-Accel-Buffering: no`, or turn off `proxy_buffering` on that route.
- **More than one instance**: the event is born in one, and the client is connected to another. Distribute with Redis, a message broker or `LISTEN/NOTIFY` from PostgreSQL. The `recent` list also needs to leave the memory.
- **HTTP/1.1**: the browser opens at most 6 connections per domain, and each tab spends one. With HTTP/2 this stops being a problem.
- **Login**: `EventSource` does not send its own headers. Use a cookie, not a token in the URL, which ends up in the logs.
- **Deploy**: all clients drop and come back together. The `retry:` field, with a random value for each one, spreads the return.

## Trade-offs

- **It is a single direction.** For a game or simultaneous editing, use WebSocket.
- **Each client occupies memory on the server**: a connection, a queue and a thread, even if virtual. Put a limit per user.
- **It does not guarantee delivery.** The browser does not confirm that it processed the event. What cannot be lost needs to be in the database, and SSE only says "there is news".
- **For an update per minute, polling is enough**, and it is much simpler to operate.
- **If the application is already reactive**, a `Flux<ServerSentEvent<T>>` from WebFlux does the same and already deals with the slow client (see `spring-webflux-reactive-controllers`).

## Documentation Links

- [Spring Framework: Asynchronous Requests](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-async.html) - doc
- [HTML Standard: Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html) - doc
