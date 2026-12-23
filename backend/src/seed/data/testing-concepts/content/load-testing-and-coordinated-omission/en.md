---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A load test answers one question: with this many people, does the system still respond well? It is easy to run one and get a beautiful answer that is wrong.

The most common mistake has a name, given by Gil Tene: **coordinated omission**. The test waits for the response before making the next request. When the server freezes, the test freezes with it, stops asking, and does not record the wait of everybody who would have arrived in the meantime.

This concept shows the mistake with numbers, how to write the test in the right way with k6, and how to find the limit of the system.

## Use Cases

- **Before a big day**: sales, enrolment, the launch of a campaign.
- **Choosing the size** of the machine, the connection pool and the number of instances.
- **Comparing two versions** before a deploy.
- **Finding what breaks first**, and seeing whether the system recovers afterwards.

## Deep Dive

### The same pause, two answers

I made a server that answers in 20 ms, and froze it for 2 seconds in the middle of a test of 10. I measured the same pause in two ways:

| | Half in up to | 99% in up to | Slowest |
|---|---|---|---|
| **closed**: 2 users, each waits for the answer | 21 ms | **31 ms** | 2,024 ms |
| **open**: 100 per second, without waiting | 21 ms | **1,937 ms** | 2,026 ms |

The server was stopped for 20% of the time, and the first report says that 99% of the requests were fast. During the pause, each of the two users made **one** request. The real people, who do not know each other, would have continued to arrive: about 200 of them.

The rule: measure from the moment when the request **should have gone out**, and not from when it managed to.

### Closed or open?

- **Closed**: a fixed number of users, and each one only makes a new request after the previous answer. It represents a system with few and known users: an internal screen, a group of workers that read from a queue.
- **Open**: requests arrive at a rate, no matter how the server is. It represents a public site.

Schroeder, Wierman and Harchol-Balter showed in 2006 that the choice changes the results a lot, and that most of the generators they surveyed assumed the closed model, a point to which people pay little attention. In many tools it is still the default: "100 virtual users" is closed.

### With k6

```javascript
import http from 'k6/http';

export const options = {
  scenarios: {
    orders: {
      executor: 'constant-arrival-rate',
      rate: 100, timeUnit: '1s', duration: '10s',
      preAllocatedVUs: 50, maxVUs: 500,
    },
  },
  thresholds: {
    http_req_duration: ['p(99)<500'],
    http_req_failed: ['rate<0.01'],
    dropped_iterations: ['count==0'],
  },
};

export default function () {
  http.get(`${__ENV.URL}/orders`);
}
```

```bash
k6 run -e URL=http://test-environment orders.js
```

`constant-arrival-rate` is the open model. The number of virtual users is only the resource for keeping the rate. In the test with the pause:

| | 99% in up to | Requests |
|---|---|---|
| `vus: 2` | 31 ms | 690 |
| `constant-arrival-rate` | **1.96 s** | 923 |

There were also 77 `dropped_iterations`: requests that k6 should have made and could not, for lack of ready virtual users. Without the threshold on this number, the test would send less load than you asked for, silently.

With a `threshold` broken, k6 exits with code 99, and the build fails. In Gatling, the open model is `constantUsersPerSec`, and the closed one is `constantConcurrentUsers`.

### Finding the limit

The server in the test handles 20 requests at a time, 20 ms each: in theory, 1,000 per second. Raising the rate:

| Rate | Half in up to | 99% in up to |
|---|---|---|
| 500/s | 21 ms | 21 ms |
| 900/s | 21 ms | 22 ms |
| 1,000/s | 97 ms | 249 ms |
| 1,200/s | 578 ms | 1,165 ms |

There is almost no warning: at 90% everything is fine, and at 100% the queue only grows. At 1,200/s, the times depend on how long the test lasted: with 4 more seconds they would be worse.

The closed model does not show this wall. With 20, 40 and 160 users, the server delivered about 900 per second in all of them, and the time went from 22 to 44 and to 178 ms. It looks like a system that degrades gently, because the users wait instead of piling up.

A real system is less regular than this one, so the time starts to rise earlier. Plan to work well below the limit.

### What to look at in the result

- **Percentiles, never only the average.** In the pause, the average was 246 ms: it describes nobody. Half waited for 21 ms, and some for 2 seconds.
- **The slowest ones matter more than it seems.** If a page makes 20 calls, and each is slow 1% of the time, 18% of the pages are slow.
- **Do not calculate the average of percentiles.** The p99 of three machines is not the average of the three p99. Combine the data, or the histograms, and calculate again.
- **Look at the server at the same time**: CPU, connection pool, garbage collection. Without it, you know that it was slow, and not why.

### Before trusting the number

- **Is the machine generating the load the limit?** If its CPU is at 100%, you measured the wrong machine.
- **Enough data.** A query in a table of 1,000 rows is fast without an index.
- **Varied requests.** Always asking for the same product tests the cache.
- **Warm up.** The JVM is slow in the first seconds. Discard them.
- **Long enough.** Memory leaks and a full disk do not appear in 5 minutes. Run a test of hours before an important date.

## Trade-offs

- **Never run it against a system that is not yours**, and warn before running it on yours. To whoever receives it, a load test is identical to an attack.
- **Production is the only place identical to production.** In a smaller environment, use it to **compare** versions, and do not promise the absolute number.
- **In every build, only a short test.** A minute with a generous limit catches a serious regression. Shared build machines vary too much for a tight limit.
- **External services enter the bill.** Simulate the payment and the email, with the real delay, and not with an immediate answer.
- **Measuring one method is something else.** For that, use JMH: see `microbenchmarking-and-jmh`.

## Documentation Links

- [Schroeder, Wierman and Harchol-Balter: Open Versus Closed, A Cautionary Tale (NSDI 2006)](https://www.usenix.org/conference/nsdi-06/open-versus-closed-cautionary-tale) - doc
- [Dean and Barroso: The Tail at Scale](https://research.google/pubs/the-tail-at-scale/) - doc
- [k6: Open and closed models](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/) - doc
- [Gatling: Injection](https://docs.gatling.io/concepts/injection/) - doc
- [wrk2, by Gil Tene: Coordinated Omission explained](https://github.com/giltene/wrk2) - doc
