---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

I called the same address a thousand times, in two ways:

| | Connections stuck at the end | Time |
|---|---|---|
| One new `HttpClient` per call | **1,000** | 327 ms |
| Only one `HttpClient` | 0 | 78 ms |

"Stuck" is the `TIME_WAIT` state: the system keeps the port reserved for a while after closing. The ports finish. In another test, on macOS, the call number 16,256 failed because there were no more.

And it is easy to fall into this, because `using var client = new HttpClient()` looks like the correct way.

## Use Cases

- Calling a payment service, a delivery one, or another API of yours.
- Putting the same key in all the calls to a service.
- Downloading a large file without filling the memory.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, on Linux.

### The recommended way

Make a class for each service that you call, and register it:

```csharp
public class GamesClient(HttpClient http)
{
    public Task<Game?> GetAsync(int id, CancellationToken ct) =>
        http.GetFromJsonAsync<Game>($"/games/{id}", ct);
}

builder.Services.AddHttpClient<GamesClient>(c =>
    c.BaseAddress = new Uri("https://games.example"));
```

Now ask for `GamesClient` in the constructor or in the route. Behind it there is the **IHttpClientFactory**, which reuses the connections. A thousand calls with it left **zero** stuck.

### Why not only a static client?

It solves the ports, but creates another problem: it never notices that the address of the service changed (DNS). I simulated a change:

| Client | After the change |
|---|---|
| Common static | Continues calling the old server |
| With a limit of 2 seconds | Goes to the new one |

If you use a static client, put the limit:

```csharp
static readonly HttpClient Http = new(new SocketsHttpHandler
{
    PooledConnectionLifetime = TimeSpan.FromMinutes(2)
});
```

The factory already does this, every 2 minutes.

### The same thing in all the calls

A `DelegatingHandler` is a [middleware](middleware-pipeline-and-program-cs) of what goes out:

```csharp
public class KeyHandler : DelegatingHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        request.Headers.Add("X-Key", "abc");
        return base.SendAsync(request, ct);
    }
}

builder.Services.AddTransient<KeyHandler>();
builder.Services.AddHttpClient<GamesClient>(c => c.BaseAddress = new Uri("https://games.example"))
    .AddHttpMessageHandler<KeyHandler>();
```

It is reused between requests. Do not keep in it the user of the moment.

### Which errors can happen

```csharp
try
{
    return await http.GetFromJsonAsync<Game>("/games/1", ct);
}
catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }     // the one who called gave up
catch (OperationCanceledException) { /* took too long */ }
catch (HttpRequestException e) when (e.StatusCode == HttpStatusCode.NotFound) { /* 404 */ }
catch (HttpRequestException) { /* no connection, or another error status */ }
```

- The default time is **100 seconds**. It is a lot: set the `Timeout`, or use the [resilience package](resilience-retries-timeouts-and-circuit-breakers).
- `GetAsync` **does not throw** on a 404 or 500: check the `StatusCode`. `GetFromJsonAsync` throws.
- If the service answers the word `null`, you receive a null object, without an error.

### Large answers

By default, `GetAsync` waits for the whole body. To start before:

```csharp
using var response = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
await using var stream = await response.Content.ReadAsStreamAsync(ct);
```

With a body of 1.5 seconds, the first way came back in 1,504 ms, and this one in 505. The `using` is mandatory here: without it, the connection stays occupied.

## Trade-offs

- **Do not keep a `GamesClient` in a singleton**: it lives forever, and loses the change of address. Ask for `IHttpClientFactory` and create one at each use.
- **Cookies**: the factory shares them between the calls, and loses them when renewing. If you need them, use a client of your own.
- **One class per service is one more file.** In exchange, the tests can change it, and the address stays in one place.

## Lab

In this lab you get a typed client `GamesClient` that throws `NotImplementedException`, a `CorrelationIdHandler` that just passes the request through and an `AddGamesClient` that registers a bare client. Your job is to configure the factory the way production code should (base address, outgoing handler, pooled connection lifetime, handler rotation) and to handle the three ways a call can end early: a 404, a timeout and a cancellation. The core idea is to see that `HttpClient` is only the tip of a handler pipeline managed by `IHttpClientFactory`.

**The scenario**

No network is used: the tests replace the primary handler with an in-process fake (`FakeHandler`) that returns JSON, a status, or hangs forever.

- `ServiceCollectionExtensions.cs`: `AddGamesClient(baseAddress, timeout)`, with the constants `ConnectionLifetime` (2 minutes) and `HandlerLifetime` (5 minutes).
- `CorrelationIdHandler.cs` (a `DelegatingHandler` with the `X-Correlation-Id` header constant), `GamesClient.cs` (`GetGameAsync`, `ReadFirstLineAsync` and two optional variants) and `Game.cs` (the `Game` record and `GameServiceTimeoutException`).

**What you will do, step by step**

1. **Configure the typed client (TODO-00).** In `AddGamesClient`, set `BaseAddress` and `Timeout` (default 30 seconds).
2. **Plug in the outgoing handler (TODO-01 and TODO-04).** Register `CorrelationIdHandler` as transient and add it with `AddHttpMessageHandler`. Then, in the handler itself, add the `X-Correlation-Id` header (a new `Guid` in "N" format) unless the request already carries one, and pass the request down the chain.
3. **Take care of connections and handlers (TODO-02 and TODO-03).** Use a `SocketsHttpHandler` as the primary handler with `PooledConnectionLifetime` equal to `ConnectionLifetime`, so a DNS change is noticed, and make the factory rotate the handler every `HandlerLifetime`.
4. **Implement the call (TODO-05).** In `GetGameAsync`, do `GET /games/{id}`: return `null` for 404, throw for any other failure status and read the JSON into a `Game` otherwise. Dispose the response.
5. **Tell a timeout from a cancellation (TODO-06).** A timeout from `HttpClient.Timeout` arrives as an `OperationCanceledException` that the caller did not ask for. Turn it into `GameServiceTimeoutException`, but let a cancellation requested through `cancellationToken` keep propagating unchanged.
6. **Do not wait for the whole body (TODO-07).** In `ReadFirstLineAsync`, do the GET without buffering the body (`HttpCompletionOption`), check the status and return only the first line of the stream. The method must return before the body has finished arriving.

**How you know you are done**

`dotnet test` is all green. You should be able to explain what handler rotation and connection lifetime are for, why a timeout and the caller's cancellation are similar exceptions that need different handling, and why `ReadFirstLineAsync` cannot use the default option that waits for the body.

**Optional challenges**

- **TODO-08:** `StreamGamesAsync` with `GetFromJsonAsAsyncEnumerable`, yielding each `Game` as it is deserialized.
- **TODO-09:** an overload of `GetGameAsync` with a per-call timeout, using a `CancellationTokenSource` linked to the token with `CancelAfter`, reporting `GameServiceTimeoutException`.

**Prerequisites:** `async`/`await` and `CancellationToken`, dependency injection (lifetimes) and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. In the starter state the tests fail (the client throws `NotImplementedException`), and each TODO is marked in a comment in the corresponding file.

## Documentation Links

- [Use the IHttpClientFactory, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/httpclient-factory) (doc)
- [HttpClient guidelines for .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/networking/http/httpclient-guidelines) (doc)
- [Send a request using HttpClient, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/networking/http/httpclient) (doc)
- [HttpClient.Timeout, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.httpclient.timeout) (doc)
- [HttpCompletionOption, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.httpcompletionoption) (doc)
- [SocketsHttpHandler.PooledConnectionLifetime, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.socketshttphandler.pooledconnectionlifetime) (doc)
- [Make HTTP requests using IHttpClientFactory in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/http-requests) (doc)
- [SocketsHttpHandler.InitialHttp2MaxConcurrentStreams, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.socketshttphandler.initialhttp2maxconcurrentstreams) (doc)
