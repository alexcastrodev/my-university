---
version: 1.0
updatedAt: 2026-12-23
title: "Investigating Performance with the USE Method"
description: "CPU at 64% on the dashboard, and the application held back in 59 of 151 periods. A checklist by resource, utilization, saturation and errors, to find the bottleneck without guessing."
difficulty: Intermediate
readingTime: 9
tags:
  - Performance
  - Observability
  - Capacity
  - Troubleshooting
prerequisites: []
related:
  - label: "Queueing Theory for Backend Developers"
    slug: queueing-theory-for-backend-developers
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
  - label: "Distributed Tracing and Observability"
    slug: distributed-tracing-and-observability
---

## Overview

"The system is slow." Someone opens the dashboard they know best, sees a number that looks high, and changes something. If it did not help, they change another. It is the most common method, and has a name: guessing.

The **USE method**, by Brendan Gregg, trades guessing for a list. For **each resource** of the system, ask three questions:

- **Utilization**: how much of the time was it busy?
- **Saturation**: is there work **waiting** for it?
- **Errors**: did something fail?

The advantage is not finding everything. It is knowing what you have **not looked at yet**.

## Why Utilization Is Not Enough

Almost every dashboard shows only the first. I made a program that receives a burst of work every 250 ms: 8 threads, 20 ms of CPU each. The average is less than 1 CPU. I ran it with three limits:

| CPU limit | Average utilization | Typical burst | Worst burst | Periods in which it was held back |
|---|---|---|---|---|
| 1 | **64%** | **72 ms** | **120 ms** | **59 of 151** |
| 2 | 32% | 25 ms | 42 ms | 1 of 138 |
| 4 | 16% | 20 ms | 29 ms | 0 of 129 |

With 64% on the dashboard, anybody would say that there is room to spare. And each burst took more than 3 times what it could. The limit of a container is counted every 100 ms: the burst spends everything in the first few, and the process is **stopped** until the next period.

Utilization is an average, and hides the instant. **Saturation** showed the problem on the first look.

## The List

For a common web application:

| Resource | Utilization | Saturation | Errors |
|---|---|---|---|
| CPU | % of the limit | periods held back, `cpu.pressure` | |
| memory | % of the limit | swap, frequent GC, `memory.pressure` | OOM kill |
| disk | % busy | operations in the queue, `io.pressure` | I/O errors |
| network | bytes against the maximum | retransmissions, drops | interface errors |
| **thread pool** | busy threads | tasks in the queue | rejected tasks |
| **connection pool** | connections in use | threads **waiting for** a connection | timeout when asking for one |
| **database** | connections, CPU | sessions waiting for a lock | deadlocks, cancelled queries |

The last three are the most forgotten, and the most frequent. A pool of 10 connections is a resource just like a disk: with 10 in use and 40 waiting, it is the bottleneck, and the CPU is at 5%.

Fill in the table for **your** system on a calm day, with the command or the chart for each cell. The cells for which you do not have an answer are the metrics that are missing.

## Where to Read It on Linux

```bash
cat /sys/fs/cgroup/cpu.stat        # nr_periods, nr_throttled
cat /sys/fs/cgroup/cpu.pressure    # some avg10=11.64 avg60=3.29
cat /sys/fs/cgroup/memory.events   # high, max, oom_kill
```

The `pressure` files are the most direct: `some avg10=11.64` says that, in the last 10 seconds, for 11.64% of the time there was someone wanting CPU and not getting it. It is saturation, already calculated by the kernel. In the test with 2 and 4 CPUs it was practically zero.

In Java, the pools show the same: `hikaricp.connections.pending` and `executor.queued` in Micrometer. See `connection-pool-sizing-with-hikaricp` and `jvm-cpu-limits-in-containers`.

## USE and RED

They answer different questions:

- **RED**, by service: requests (*rate*), errors, duration. It says **that** there is a problem, and who feels it.
- **USE**, by resource: it says **where** it is.

A good alert comes from RED, because users do not feel CPU. The investigation continues with USE. And between them, a trace says which part of the path took the time.

## A Script

1. **Confirm it with a number.** "Slow" since when, in which endpoint, in which percentile? See `describing-performance-latency-and-percentiles`.
2. **Did something change?** Deploy, configuration, traffic, data volume. Most of the time the answer is here.
3. **Go through the list**, starting with saturation and errors, which are quick to rule out.
4. **One hypothesis at a time.** Say what you expect to see before changing. If you did not see it, undo it.
5. **Look again at the entire list.** Solving a bottleneck reveals the next one. A larger connection pool may only move the queue into the database.

## Trade-offs

- **It does not find everything.** A bad algorithm, or 300 small queries in a row, use little of each resource and wait a lot. For those, use a trace and a profiler.
- **High utilization is not always bad.** A batch job at 100% CPU is making good use of what you paid for. The problem is having someone waiting.
- **For latency, leave room.** In a queue, the wait grows very fast above 70 or 80%. See `queueing-theory-for-backend-developers`.
- **Use small intervals.** An average of 1 minute hides a 5 second burst, as in the test.
- **More machine is sometimes the right answer.** One more CPU costs little compared with a week of investigation. But first know **which** resource is missing: adding CPU does not help a full connection pool.

## Interview Questions

- A service has CPU at 60% and high latency. What would you look at?
- What is the difference between utilization and saturation? Give an example with a connection pool.
- Why can a container with a limit of 1 CPU be held back with an average below 100%?
- When would you use RED, and when USE?
- You doubled the connection pool and the latency got worse. What may have happened?

## References

- [Gregg, "The USE Method"](https://www.brendangregg.com/usemethod.html)
- [Linux kernel: PSI, Pressure Stall Information](https://docs.kernel.org/accounting/psi.html)
- [Linux kernel: Control Group v2](https://docs.kernel.org/admin-guide/cgroup-v2.html)
