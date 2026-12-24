---
version: 1.1
updatedAt: 2026-12-24
title: "SignalR, WebSockets e Server-Sent Events"
summary: "A conexão caiu por um instante, voltou sozinha, e a pessoa nunca mais recebeu uma mensagem. Como o servidor pode falar primeiro, com SignalR e Server-Sent Events, e o que refazer depois de uma queda."
---
## Objective

Normalmente, o navegador pergunta e o servidor responde. O servidor não consegue dizer "seu pedido saiu!" por conta própria. Para isso, uma conexão fica **aberta**, como uma ligação que ninguém desliga.

No .NET, o **SignalR** cuida dessa ligação. Se a internet cai, ele liga de novo sozinho. Mas veja o que medi, com uma pessoa acompanhando o pedido 42:

| Momento | Mensagens recebidas |
|---|---|
| Antes da queda | 1 de 1 |
| Depois que reconectou sozinho | **0 de 1** |
| Reconectando e entrando no grupo de novo | 1 de 1 |

É uma ligação nova. O servidor não lembra que essa pessoa acompanhava o pedido. Este erro só aparece em produção, com internet de verdade.

## Use Cases

- Um aviso quando algo muda: um pedido, um pagamento, um relatório que ficou pronto.
- Chat, ou duas pessoas na mesma tela.
- Uma barra de progresso de uma tarefa longa.

## Deep Dive

Rodei o servidor no .NET 10.0.16 e no 11.0.1, e medi a queda com o cliente .NET. O código do navegador, abaixo, segue a documentação: não o rodei.

### Qual usar?

| | Quem fala | Bom para |
|---|---|---|
| **SSE** | só o servidor | progresso, preços, texto de uma IA |
| **SignalR** | os dois | chat, grupos, avisos para uma pessoa |
| **WebSocket** puro | os dois | quando o outro lado exige |

E existe a opção mais simples de todas: perguntar a cada 30 segundos. Se um atraso não incomoda ninguém, prefira-a.

### SignalR: o servidor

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

O **hub** é a central telefônica. O **grupo** é uma sala: quem está nela recebe a mensagem. O `IHubContext` deixa você mandar de qualquer lugar do código.

### SignalR: o navegador

```javascript
const connection = new signalR.HubConnectionBuilder()
    .withUrl("/hubs/orders")
    .withAutomaticReconnect()
    .build();

connection.on("StatusChanged", (id, status) => show(id, status));
connection.onreconnected(() => connection.invoke("Follow", orderId));    // sem isto, silêncio

await connection.start();
await connection.invoke("Follow", orderId);
```

O `withAutomaticReconnect` tenta 4 vezes, em 0, 2, 10 e 30 segundos, e depois desiste. E as mensagens mandadas **durante** a queda se perdem. Ao voltar, pergunte também a situação atual por uma rota normal.

### Mensagens grandes

O limite é de 32 KB para o que o cliente manda. Mandei 40.000 letras:

```text
The server closed the connection with the following error: Connection closed with an error.
```

Ele não recusou a mensagem: fechou a **conexão**. Mande arquivos por uma rota normal, e pelo SignalR só o aviso.

### SSE: mais simples, para uma direção

Você não precisa de nenhum pacote:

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

As mensagens chegaram uma a uma, em 5, 507 e 1.007 ms, e não todas no fim.

O `EventId` é um marcador de página. Se a conexão cai, o navegador reconecta e diz qual foi a última que leu. Parei na 3, e continuou na 4. Mas quem faz isso é o **seu** código, com o `Last-Event-ID`: o .NET só entrega o número.

### Mais de um servidor

A Ana está conectada ao servidor 1, e o aviso saiu do servidor 2. Ela não recebe nada. Duas soluções:

- **Redis** no meio, com `AddStackExchangeRedis`, que espalha a mensagem;
- **Azure SignalR**, que guarda todas as conexões para você.

Com o Redis, cada pessoa também precisa voltar sempre ao mesmo servidor (sticky session).

### Quem é você?

Ponha `[Authorize]` no hub, como em qualquer rota. O navegador não consegue mandar um cabeçalho em um WebSocket, então o token vai no **endereço**. Endereços costumam ir para o log: cuidado para não escrevê-los.

E confira se a pessoa pode acompanhar **aquele** pedido. No `Follow` acima, qualquer um acompanha qualquer um.

## Trade-offs

- **Cada aba aberta é uma conexão**, mesmo sem nada acontecendo.
- **Não é uma entrega garantida.** O que não pode se perder, grave antes no banco, e use a mensagem só como aviso.
- **A cada deploy, todo mundo reconecta** ao mesmo tempo. Teste esse momento.

## Documentation Links

- [Use hubs in ASP.NET Core SignalR, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/signalr/hubs?view=aspnetcore-10.0) (doc)
- [ASP.NET Core SignalR .NET client, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/signalr/dotnet-client?view=aspnetcore-10.0) (doc)
- [ASP.NET Core SignalR configuration, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/signalr/configuration?view=aspnetcore-10.0) (doc)
- [ASP.NET Core SignalR production hosting and scaling, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/signalr/scale?view=aspnetcore-10.0) (doc)
- [WebSockets support in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/websockets?view=aspnetcore-10.0) (doc)
- [What's new in ASP.NET Core in .NET 10, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0?view=aspnetcore-10.0) (doc)
