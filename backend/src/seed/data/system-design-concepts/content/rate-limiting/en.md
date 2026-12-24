---
version: 1.1
updatedAt: 2026-12-24
title: Rate Limiting
description: "How to limit the requests of each client. A limit of 100 per window let 200 pass in 153 ms, and a common version of the sliding log let 1,000 pass. The token bucket, tested in Redis, and where to put it."
difficulty: Intermediate
readingTime: 7
tags:
  - Scalability
  - Caching
  - API Design
  - Fault Tolerance
prerequisites:
  - HTTP request/response basics
  - Caching Strategies and CDNs
related:
  - The API Gateway
  - Caching Strategies and CDNs
  - Load Balancing Strategies
---

## Overview

A limiter with the rule "100 requests per window" accepted 200 requests in 153 ms. Another one, which looked more precise, accepted 1,000. Both are common in examples on the internet. This lesson shows why they fail and gives a version that held.

Rate limiting means refusing requests above a limit, with the status `429 Too Many Requests`. It protects the system from a client with a bug, from a peak, and from abuse.

I ran the tests with Redis 8, with up to 50 connections at the same time.

## The Fixed Window

Count the requests of each client in each minute. When the minute changes, the count returns to zero.

The problem is the change of window. The client sends 100 requests at the end of one and 100 at the start of the next. Both windows respected the limit, and your server received double.

| Limit of 100 | Requests accepted |
|---|---|
| 150 at the end of a window and 150 at the start of the next | 200, in 153 ms |

It is still a good choice when the limit is generous. It needs only one small counter per client.

## The Sliding Log

Keep the time of each request, delete the old ones and count the rest. There is no change of window. But three details break it:

| Error | What happened |
|---|---|
| Using the time as the identifier: two requests in the same millisecond become one | 1,000 requests together, limit of 100: **1,000 accepted** |
| Counting the refused requests too | a client that insisted 20 times per second, with a limit of 10, passed only 10 times in 3 s |
| Reading the counter and writing it in two commands | 1,000 requests together, limit of 100: **1,000 accepted** |

The third applies to every algorithm: reading, deciding and writing must be one single operation. It also costs more memory: 39 KB for a client with 1,000 requests, against 83 bytes for the bucket below.

## The Token Bucket

Each client has a bucket with tokens. Each request spends one. The bucket fills again at a constant speed, up to a maximum. So a short burst passes, and a high rate for a long time does not.

This script runs inside Redis, in one single operation:

```lua
local time = redis.call('TIME')
local now = time[1] * 1000 + time[2] / 1000
local capacity = tonumber(ARGV[1])
local perSecond = tonumber(ARGV[2])

local saved = redis.call('HMGET', KEYS[1], 'tokens', 'at')
local tokens = tonumber(saved[1]) or capacity
local at = tonumber(saved[2]) or now

tokens = math.min(capacity, tokens + (now - at) / 1000 * perSecond)
local allowed = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
end

redis.call('HSET', KEYS[1], 'tokens', tokens, 'at', now)
redis.call('PEXPIRE', KEYS[1], math.ceil(capacity / perSecond * 1000))
return { allowed, math.ceil((1 - tokens) / perSecond * 1000) }
```

It receives the size of the bucket and how many tokens return per second. It answers if the request can pass and, if not, how many milliseconds to wait. With a bucket of 20 and 10 per second:

| Test | Accepted |
|---|---|
| 1,000 requests together | 20 |
| Insisting for 3 s afterwards | 30 |

Exactly the rule. Each check took about 47 microseconds in my network, which was local.

## Where to Put It

```mermaid
flowchart LR
    C["Client"] --> G["Gateway"]
    G -->|"within the limit"| S["Service"]
    G -.->|"above: 429"| C
    G <--> R[("Redis: one bucket per client")]
```

Put it before the expensive work. Refusing after consulting the database protects nothing. And keep the count in a shared place: with 10 servers and a counter in the memory of each one, the real limit is 10 times larger.

In the refusal, send the header `Retry-After` with the wait in seconds. Without it, the client tries again immediately.

## Who Is the Client

- **User or API key**: the best, when there is a login.
- **IP address**: for what is open. A company or a mobile network can have thousands of people behind one address, so use a larger limit.
- **Login**: limit by IP and also by account. Only by IP, an attacker with many addresses tries passwords of the same account without a barrier.

If you read the IP from the header `X-Forwarded-For`, accept it only from your own proxy. The client can write anything there.

## Trade-offs

- **Fixed window**: the cheapest, and lets double pass in the change of window.
- **Log**: exact, but it uses memory for each request.
- **Token bucket**: small, and accepts bursts. You need to choose two numbers in place of one.
- **If Redis goes down**, decide before: letting everything pass keeps the site working, refusing everything protects the system. For login, refusing is safer.

## Interview Questions

- Why did a limit of 100 per window accept 200 requests in 153 ms?
- What happens if the limiter reads the counter and writes it in two commands?
- What are the two numbers of the token bucket, and what does each one control?
- Why is a limit only by IP not enough on the login page?

## References

- [Cloudflare Learning Center — What is Rate Limiting?](https://www.cloudflare.com/learning/bots/what-is-rate-limiting/)
- [Stripe Engineering — Scaling your API with rate limiters](https://stripe.com/blog/rate-limiters)
- [Redis Documentation — Rate limiting patterns](https://redis.io/glossary/rate-limiting/)
- [AWS — Throttling a tiered, multi-tenant REST API](https://aws.amazon.com/blogs/architecture/throttling-a-tiered-multi-tenant-rest-api-at-scale-using-api-gateway-part-1/)
