---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Normally, the browser asks and the server answers. The server cannot say "your order has left!" on its own. For this, a connection stays **open**, like a phone call that nobody hangs up.

In .NET, **SignalR** takes care of this call. If the internet drops, it calls again alone. But look at what I measured, with a person following order 42:

| Moment | Messages received |
|---|---|
| Before the drop | 1 of 1 |
| After it reconnected alone | **0 of 1** |
| Reconnecting and entering the group again | 1 of 1 |

It is a new call. The server does not remember that this person was following the order. This error appears only in production, with real internet.

## Use Cases

- A notification when something changes: an order, a payment, a report that got ready.
- Chat, or two people on the same screen.
- A progress bar of a long task.

## Deep Dive

I ran the server on .NET 10.0.16 and 11.0.1, and measured the drop with the .NET client. The browser code below follows the documentation: I did not run it.

### Which one to use?

| | Who speaks | Good for |
|---|---|---|
| **SSE** | only the server | progress, prices, text of an AI |
| **SignalR** | both | chat, groups, warnings to a person |
| **WebSocket** alone | both | when the other side requires it |

And there is the simplest option of all: asking every 30 seconds. If a delay does not bother anybody, prefer it.

### SignalR: the server

```csharp
public interface IOrderClient
{
    Task StatusChanged(string orderId, string status);
}

public class OrderHub : Hub<IOrderClient>
{
    public Task Follow(string orderId) => Groups.AddToGroupAsync(Context.ConnectionId, orderId);
}
```

```csharp
builder.Services.AddSignalR();

var app = builder.Build();
app.MapHub<OrderHub>("/hubs/orders");

app.MapPost("/orders/{id}/ship", async (string id, IHubContext<OrderHub, IOrderClient> hub) =>
{
    await hub.Clients.Group(id).StatusChanged(id, "shipped");
    return Results.Ok();
});
```

The **hub** is the telephone exchange. The **group** is a room: whoever is in it receives the message. The `IHubContext` lets you send from any place in the code.

### SignalR: the browser

```javascript
const connection = new signalR.HubConnectionBuilder()
    .withUrl("/hubs/orders")
    .withAutomaticReconnect()
    .build();

connection.on("StatusChanged", (id, status) => show(id, status));
connection.onreconnected(() => connection.invoke("Follow", orderId));    // without this, silence

await connection.start();
await connection.invoke("Follow", orderId);
```

`withAutomaticReconnect` tries 4 times, in 0, 2, 10 and 30 seconds, and then gives up. And the messages sent **during** the drop are lost. When coming back, also ask for the current situation by a normal route.

### Large messages

The limit is 32 KB for what the client sends. I sent 40,000 letters:

```text
The server closed the connection with the following error: Connection closed with an error.
```

It did not refuse the message: it closed the **connection**. Send files by a normal route, and by SignalR only the warning.

### SSE: simpler, for one direction

You need no package:

```csharp
app.MapGet("/progress", (HttpContext context, CancellationToken ct) =>
{
    var last = int.TryParse(context.Request.Headers["Last-Event-ID"], out var n) ? n : 0;
    return TypedResults.ServerSentEvents(Progress(last + 1, ct));
});

static async IAsyncEnumerable<SseItem<int>> Progress(int from, [EnumeratorCancellation] CancellationToken ct)
{
    for (var step = from; step <= 10; step++)
    {
        yield return new SseItem<int>(step * 10, "progress") { EventId = step.ToString() };
        await Task.Delay(500, ct);
    }
}
```

```javascript
const source = new EventSource("/progress");
source.addEventListener("progress", e => {
    bar.value = e.data;
    if (e.data === "100") source.close();
});
```

The messages arrived one by one, at 5, 507 and 1,007 ms, and not all at the end.

The `EventId` is a bookmark. If the connection drops, the browser reconnects and says which was the last one it read. I stopped at 3, and it continued at 4. But the one that does this is **your** code, with `Last-Event-ID`: .NET only delivers the number.

### More than one server

Ana is connected to server 1, and the warning came out of server 2. She receives nothing. Two solutions:

- **Redis** in the middle, with `AddStackExchangeRedis`, which spreads the message;
- **Azure SignalR**, which keeps all the connections for you.

With Redis, each person also needs to always return to the same server (sticky session).

### Who are you?

Put `[Authorize]` on the hub, as on any route. The browser cannot send a header in a WebSocket, so the token goes in the **address**. Addresses usually go to the log: be careful not to write them.

And check whether the person can follow **that** order. In `Follow` above, anybody can follow any one.

## Trade-offs

- **Each open tab is a connection**, even without anything happening.
- **It is not a guaranteed delivery.** For what cannot be lost, write it in the database first, and use the message only as a warning.
- **On each deploy, everybody reconnects** at the same time. Test this moment.

## Documentation Links

- [Use hubs in ASP.NET Core SignalR, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/signalr/hubs?view=aspnetcore-10.0) (doc)
- [ASP.NET Core SignalR .NET client, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/signalr/dotnet-client?view=aspnetcore-10.0) (doc)
- [ASP.NET Core SignalR configuration, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/signalr/configuration?view=aspnetcore-10.0) (doc)
- [ASP.NET Core SignalR production hosting and scaling, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/signalr/scale?view=aspnetcore-10.0) (doc)
- [WebSockets support in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/websockets?view=aspnetcore-10.0) (doc)
- [What's new in ASP.NET Core in .NET 10, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0?view=aspnetcore-10.0) (doc)
