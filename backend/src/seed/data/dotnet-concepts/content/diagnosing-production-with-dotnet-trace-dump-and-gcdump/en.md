---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

An endpoint waits 100 ms and answers. With 300 people at the same time, I measured before and after exchanging **one word**:

| Code | Half answered in | The slowest |
|---|---|---|
| `GetQuoteAsync().Result` | 1.19 s | 3.25 s |
| `await GetQuoteAsync()` | **0.10 s** | 0.13 s |

How would you discover this in production, without a debugger and without restarting? .NET has tools that look at a program **while it runs**. I created an application with four defects, and this lesson finds each one.

## Use Cases

- The application is slow, and nobody knows why.
- The memory only grows.
- The application froze.

## Deep Dive

I ran everything on Linux, on .NET 10 and 11.

### Which tool to use?

| What you see | Start with |
|---|---|
| High processor use | `dotnet-stack` or `dotnet-trace` |
| Memory growing | `dotnet-gcdump`, twice |
| Slow, with the processor idle | `dotnet-stack` |
| Frozen | `dotnet-stack`, and then `dotnet-dump` |

To install and find the number of the process:

```bash
dotnet tool install -g dotnet-stack      # the same for trace, gcdump, dump, counters
dotnet-stack ps
```

Use the same user that runs the application.

### 1. High processor use

`dotnet-stack` shows what each thread is doing now:

```bash
dotnet-stack report -p 448
```

```text
CPU_TIME
Shop!Report.IsPrime(int32)
Shop!Report.Count(int32)
```

Run it three times. If the same method always appears, it is the culprit. Mine tested divisions beyond what was necessary: when correcting it, the request went from 130 to 2 ms.

For more detail, record for some seconds and open the file at speedscope.app:

```bash
dotnet-trace collect -p 448 --duration 00:00:00:10 --format speedscope
```

In the summary of `dotnet-trace`, the first places are usually threads that are **waiting**. Ignore the names with `Wait`, and look for yours.

### 2. Memory that only grows

Take two photos, with some time between them, and compare the **counts**:

```bash
dotnet-gcdump collect -p 448 -o one.gcdump
dotnet-gcdump collect -p 448 -o two.gcdump
dotnet-gcdump report two.gcdump
```

| After | `byte[]` of 10 KB alive |
|---|---|
| 2,000 requests | 2,000 |
| 4,000 requests | **4,000** |

One for each request: nobody lets them go. To know **who** holds them, take a complete copy of the memory:

```bash
dotnet-dump collect -p 448 --type Heap -o app.dmp
dotnet-dump analyze app.dmp
> dumpheap -type OrderSession
> gcroot 00ffbf740ab6c8
```

```text
(strong handle)
  -> System.EventHandler (static variable: ...)
  -> System.EventHandler
  -> OrderSession
```

A static event was holding everything. Whoever does `+=` needs to do `-=`.

**Do not trust an answer of zero.** The result above is from .NET 11. On .NET 10.0.16, in Linux arm64, the same command answered `Found 0 unique roots` for an object that was alive. If this happens, the counts of the two photos are still valid: look in the code for who keeps that type.

### 3. Slow, with the processor idle

It is the case from the start of the lesson. `dotnet-stack` showed 93 threads, and **87 of them were stopped in the same place**:

```text
System.Threading.Tasks.Task.InternalWaitCore(...)
```

They are waiting for a `Task` with `.Result` or `.Wait()`. There are no threads left to serve the others. The correction is `await`, from the beginning to the end.

### 4. Frozen

Two operations take the same two locks, in opposite orders. Each one waits for the other forever. In a copy of the memory, `syncblk` shows who holds each lock:

```text
Index  MonitorHeld  Owning Thread
    5            3  1f23
    6            3  1f21
```

The correction is to always take the locks in the same order. Notice that the frozen application also **ignored** the request to close (`SIGTERM`): only `kill -9` worked.

### In a container

The tools talk through a file in `/tmp`. If the image has no shell, use another container, sharing the processes and `/tmp` of the first (in Kubernetes, `kubectl debug`). I did not test this part.

## Trade-offs

- **The memory copy has everything**: passwords, customer data. Treat it as a backup of the database.
- **Collecting has a cost**: the copy was 364 MB, against 0.9 MB of `gcdump`. And `gcdump` forces a memory cleaning. Start with the lightest.
- **If nobody will use these tools**, turn them off with `DOTNET_EnableDiagnostics=0`. The application disappeared from the list.
- **Practice before the incident**: install the tools and test the access on a normal day.

## Documentation Links

- [dotnet-trace performance analysis utility, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-trace) (doc)
- [Investigate performance counters (dotnet-counters), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-counters) (doc)
- [Dump collection and analysis utility (dotnet-dump), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-dump) (doc)
- [Heap analysis tool (dotnet-gcdump), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-gcdump) (doc)
- [Inspect managed stack traces (dotnet-stack), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-stack) (doc)
- [Collect diagnostics in Linux containers, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/diagnostics-in-containers) (doc)
