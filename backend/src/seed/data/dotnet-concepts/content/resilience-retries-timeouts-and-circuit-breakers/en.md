---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

The other service failed twice and came back. With one line more in my client:

```csharp
.AddStandardResilienceHandler();
```

| | Without it | With it |
|---|---|---|
| `GET` | 503 | **200**, on the third attempt |
| `POST` | 503 | 200, but the server received the order **3 times** |

The first line is what everybody wants. The second is what nobody notices until a customer pays three times.

This lesson shows the four tools of this package, and how to use them safely.

## Use Cases

- Calling a service that sometimes fails for an instant.
- Preventing one slow service from stopping your API.
- Deciding what can be repeated.

## Deep Dive

I ran everything with `Microsoft.Extensions.Http.Resilience` 10.11, which uses the **Polly** library, on .NET 10 and 11.

### Turning it on

```bash
dotnet add package Microsoft.Extensions.Http.Resilience
```

```csharp
builder.Services.AddHttpClient<GamesClient>(c => c.BaseAddress = new Uri("https://games.example"))
    .AddStandardResilienceHandler(o => o.Retry.DisableForUnsafeHttpMethods());
```

With `DisableForUnsafeHttpMethods`, the `POST` arrived only **once**. Make this your default.

### 1. Trying again

By default there are 3 more attempts, with a wait that grows and has a bit of chance in it. A service that never came back took **6.6 seconds** to give an error, and received 4 calls.

It tries again on connection errors, on 5xx, on 408 and on 429. A 404 is an answer, and is not repeated.

To repeat a `POST` with safety, the other side needs to [recognize the repeated order](rest-semantics-status-codes-and-idempotency), by a key.

### 2. Giving up

There are two times:

| | Default | Is valid for |
|---|---|---|
| Of each attempt | 10 s | One call |
| Total | 30 s | All of them, with the waits |

I put 300 ms per attempt and 2 repetitions, against a slow service. The error came in 1 second, after 3 calls, and is called `TimeoutRejectedException`.

Think of who is waiting: if the browser gives up in 10 seconds, 30 is useless.

### 3. Stopping insisting

If the service is down, calling it more only makes it worse. The **circuit breaker** notices and answers with an error immediately, without calling:

```text
calls 1 to 5    503                       the service received 5
calls 6 and 7   BrokenCircuitException    it received nothing
after a while   200                       one call tested, and it worked
```

By default it only opens with **100 calls in 30 seconds** and 10% of failure. On an API with little movement, it will never open. Reduce it:

```csharp
o.CircuitBreaker.MinimumThroughput = 10;
o.CircuitBreaker.FailureRatio = 0.5;
```

### 4. Asking twice

If the first answer is slow, *hedging* sends a second request and keeps the one that arrives first:

```csharp
.AddStandardHedgingHandler().Configure(o => o.Hedging.Delay = TimeSpan.FromMilliseconds(200));
```

The first request took 3 seconds. The answer came in **221 ms**, from the second. Use it only for reading, and when the other side can stand more calls.

### And when everything fails?

The user is still there. Decide what to show: a saved copy, a page without that part, or a clear message. The package does not do this for you.

## Trade-offs

- **Retrying increases the load when the service is worst.** If three services in a chain try 4 times each, one click becomes 64 calls. Retry in only one layer.
- **It hides problems.** Everything works, but slower. Follow the number of retries in the [metrics](opentelemetry-logs-metrics-and-traces).
- **Only one handler per client.** Putting two multiplies the attempts.

## Lab

In this lab you get two named HTTP clients, `orders` and `catalog`, with no resilience at all. Your job is to configure `Microsoft.Extensions.Http.Resilience` (Polly v8) on them and observe what each strategy does to the number of requests that reach the server. The core idea is to feel that retry, timeout and circuit breaker are not decoration: each one changes the call count, and misconfigured they get in each other's way (a retried POST can create three orders, a breaker that never opens protects nobody).

**The scenario**

No network and no real server. The tests use `ScriptedHandler`, an in-process `HttpMessageHandler` that counts hits (`Hits`) and answers 503, hangs or recovers on demand.

- `ResilienceClients.cs`: everything you touch is here. `AddOrdersClient` and `ConfigureOrders` (retries and timeouts), `AddCatalogClient` and `ConfigureCatalog` (circuit breaker), and two optional clients, `pricing` and `strict`.

Read the validation errors the options throw carefully: they are part of the lesson (for example, the breaker's `SamplingDuration` must be at least twice the attempt timeout, and `MaxRetryAttempts` cannot be 0).

**What you will do, step by step**

1. **Add the standard handler (TODO-00 and TODO-01).** In `AddOrdersClient` and `AddCatalogClient`, add the standard resilience handler, configured by `ConfigureOrders` and `ConfigureCatalog` respectively.
2. **Configure the `orders` retries (TODO-02 and TODO-03).** Allow 2 retries with a 10 ms base delay (the tests must stay fast) and never retry unsafe methods such as POST.
3. **Configure the `orders` timeouts (TODO-04).** Attempt timeout 300 ms, total timeout 5 s and breaker `SamplingDuration` 10 s, to satisfy the validation rule.
4. **Turn off GET retries on `catalog` (TODO-05).** `MaxRetryAttempts` cannot be 0: find the method that disables retries for a verb, so the breaker sees each failure once.
5. **Tune the circuit breaker (TODO-06).** Attempt timeout 1 s, total 5 s, and a breaker that opens after 5 calls when at least half failed within 10 s, staying open for 1 s. The default `MinimumThroughput` is 100, which is why it would never open in the tests.

**How you know you are done**

`dotnet test` is all green. You should be able to explain, by looking at `Hits`, why a GET that fails twice reaches 3 hits, why a POST stays at 1, why an open circuit throws `BrokenCircuitException` without touching the server and how it closes again after a probe succeeds.

**Optional challenges**

- **TODO-07:** on `pricing`, use `AddStandardHedgingHandler` (sends a second request after 100 ms of silence, at most one extra attempt).
- **TODO-08:** on `strict`, build a custom pipeline named "strict" with `AddResilienceHandler`: outer timeout 1 s, then a retry (3 attempts, 50 ms) and an inner timeout of 300 ms. Order matters: the first strategy added is the outermost.

**Prerequisites:** `IHttpClientFactory` and named clients (the HttpClient lab), idempotency of HTTP methods and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. In the starter state the clients have no resilience, so the tests that depend on retry, timeout or breaker fail until you complete the TODOs marked in comments in `ResilienceClients.cs`.

## Documentation Links

- [Build resilient HTTP apps: Key development patterns, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/resilience/http-resilience) (doc)
- [Introduction to resilient app development, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/resilience/) (doc)
- [Use the IHttpClientFactory, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/httpclient-factory) (doc)
- [Polly documentation: Retry strategy](https://www.pollydocs.org/strategies/retry.html) (doc)
- [Polly documentation: Circuit breaker strategy](https://www.pollydocs.org/strategies/circuit-breaker.html) (doc)
- [Polly documentation: Hedging strategy](https://www.pollydocs.org/strategies/hedging.html) (doc)
