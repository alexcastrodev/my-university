---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A long operation owes two things to whoever started it: a way to **stop** and a way to **know how far it got**. C# has a type for each, `CancellationToken` and `IProgress<T>`, and both are contracts: nothing happens if the code in the middle does not cooperate.

Misuse is common enough to be studied. Okur and colleagues analyzed 1,378 open source applications to see how developers use and misuse asynchronous constructs in C#, and built tools to correct the most frequent errors.

This concept covers what usually goes wrong: work that ignores the token, a timeout that does not stop anything, not knowing who cancelled, and progress that arrives late and out of order. The outputs come from .NET 11.

## Use Cases

- **A Cancel button** in an import or report.
- **A time limit** for an operation, without confusing it with the user giving up.
- **A progress bar** in a console, desktop or web application.
- **Writing a library method** that others can cancel.

## Deep Dive

### Cancelling is a request

A calculation of 1 second, with the token cancelled at 200 ms:

| Code | Result |
|---|---|
| receives the token and never looks at it | finished, in 1,003 ms |
| calls `ThrowIfCancellationRequested()` in the loop | cancelled, at 207 ms |

`Task.Run(work, token)` only avoids **starting** if the token is already cancelled. After that, it is up to the code:

```csharp
long Process(ReadOnlySpan<Row> rows, CancellationToken ct)
{
    long total = 0;
    for (var i = 0; i < rows.Length; i++)
    {
        if ((i & 1023) == 0) ct.ThrowIfCancellationRequested();
        total += rows[i].Value;
    }
    return total;
}
```

In I/O, pass the token to each asynchronous call. In a calculation, check every so many items: often enough to respond quickly, rarely enough not to weigh.

### `WaitAsync` gives up waiting, and the work goes on

```csharp
await work.WaitAsync(TimeSpan.FromMilliseconds(100));
```

```
TimeoutException at 100 ms, work finished = False
later:           600 ms,    work finished = True
```

`WaitAsync` limits **how long you wait**. The work continued using CPU until the end. Use it for code that does not accept a token, and prefer the token whenever there is one.

### Who cancelled?

The user giving up and your time limit running out arrive as the same exception, `OperationCanceledException`. They ask for different responses: in the first there is no one to answer, and in the second you have an error to report. Look at the caller's token:

```csharp
async Task<string> CallAsync(CancellationToken caller)
{
    using var linked = CancellationTokenSource.CreateLinkedTokenSource(caller);
    linked.CancelAfter(TimeSpan.FromSeconds(2));
    try
    {
        return await FetchAsync(linked.Token);
    }
    catch (OperationCanceledException) when (!caller.IsCancellationRequested)
    {
        throw new TimeoutException("The service did not respond in 2 seconds.");
    }
}
```

The caller's cancellation goes up unchanged, which is what those above expect.

### The `using` that avoids a leak

A linked source registers itself with the parent token. If the parent lives as long as the application (a shutdown token, for instance), each one that is not disposed stays there:

| 100,000 linked sources | Memory retained |
|---|---|
| without `Dispose` | 14 MB |
| with `using` | 11 KB |

### Progress: `Progress<T>` does not call you immediately

```csharp
var progress = new Progress<int>(v => Console.WriteLine(v));
await Task.Run(() => Work(progress));
```

`Progress<T>` was made for user interfaces: it captures the `SynchronizationContext` where it was created and delivers there, so the callback can touch the screen. In a console or in ASP.NET Core there is no such context, and each report goes to the thread pool. With 1,000 reports:

```
received before the work returned     1
received afterwards                 999
out of order                          7 times
last value received                   1
```

The bar would end showing **1**. If you need order, implement the interface, which has a single method:

```csharp
sealed class SyncProgress<T>(Action<T> handler) : IProgress<T>
{
    public void Report(T value) => handler(value);
}
```

```
last value received   999
late                    0
```

Here the callback runs on the thread doing the work, and a slow callback slows down the work.

### Writing a method that others can use

```csharp
public async Task ImportAsync(
    Stream source,
    IProgress<ImportProgress>? progress = null,
    CancellationToken cancellationToken = default)
{
    // ...
    progress?.Report(new ImportProgress(done, total));
}

public readonly record struct ImportProgress(int Done, int Total);
```

The token comes last, and the progress before it, both optional. Report at reasonable intervals: 100 times in total is enough for a bar, and one report per row in a file with millions floods whoever receives it.

## Trade-offs

- **Where to stop looking at the token.** After the point of no return (a payment sent, a commit under way), cancelling leaves the state half done. From there on, pass `CancellationToken.None`.
- **Cancellation is not an error.** Do not log it as a failure. It would fill the alerts with users closing the tab.
- **A callback in `token.Register` can explode in the face of whoever cancels.** An exception inside it came out of `Cancel()` as an `AggregateException`. Keep these callbacks short and without exceptions.
- **`async void` and progress do not mix.** An asynchronous callback in `Progress<T>` is `async void`: no one waits for it or sees its exception. For something asynchronous, use a `Channel<T>`.

## Documentation Links

- [A Study and Toolkit for Asynchronous Programming in C#, Okur, Hartveld, Dig and van Deursen, ICSE 2014](https://www.ideals.illinois.edu/items/45821/bitstreams/145699/data.pdf) (paper)
- [Cancellation in managed threads, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/threading/cancellation-in-managed-threads) (doc)
- [Progress(T) class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.progress-1) (doc)
- [Task.WaitAsync, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.threading.tasks.task.waitasync) (doc)
