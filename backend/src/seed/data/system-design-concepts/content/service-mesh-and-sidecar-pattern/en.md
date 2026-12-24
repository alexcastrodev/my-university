---
version: 1.1
updatedAt: 2026-12-24
title: "Service Mesh and the Sidecar Pattern"
description: "Two proxies with encryption added 0.17 ms per call, and with new attempts turned 100 errors in 400 into zero, without changing the code. What a service mesh does, what it costs, and when it is too much."
difficulty: Advanced
readingTime: 4
tags:
  - Microservices
  - Networking
  - Distributed Systems
  - Observability
  - Security
prerequisites:
  - label: "The API Gateway"
    slug: api-gateway
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
related:
  - label: "The API Gateway"
    slug: api-gateway
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
  - label: "Distributed Tracing and Observability"
    slug: distributed-tracing-and-observability
  - label: "Authentication and Authorization at Scale"
    slug: authentication-and-authorization-at-scale
---

## Overview

I put an Envoy proxy beside each of two services, and compared:

| | Median | The 1% slowest |
|---|---|---|
| Direct call | 0.075 ms | 0.18 ms |
| Through two proxies | 0.283 ms | 0.47 ms |
| Two proxies, with encryption | **0.244 ms** | **0.44 ms** |

Encryption did not weigh: the difference between the last two is within the variation of the test. What costs is passing through the proxies, about 0.17 ms per call.

Then I made the service fail in 1 of each 4 requests, and turned on two new attempts in the proxy:

| | Errors in 400 requests |
|---|---|
| Without new attempts | 100 |
| With | **0** |

The code of the two services did not change. This is the promise of a **service mesh**: security, new attempts and metrics between services, outside the code.

## How It Works

```mermaid
flowchart LR
    subgraph P1["Orders"]
      A["Application"] --> E1["Proxy"]
    end
    subgraph P2["Payments"]
      E2["Proxy"] --> B["Application"]
    end
    E1 -->|"encrypted, both identified"| E2
    C["Control"] -.->|"rules and certificates"| E1
    C -.-> E2
```

- **The proxies** (*sidecars*) stay beside each copy of the application, and all the traffic passes through them.
- **The control** distributes rules and certificates.

The application calls `http://payments` as always, and does not know that there is a proxy.

## The Greatest Gain: Identity

Each service has a certificate, and both sides check. I tried to call payments without one, and the connection was closed. Then a rule such as "only `orders` calls `payments`" no longer depends on the IP address.

Changing hundreds of certificates every day by hand does not work. The mesh does it alone, and this is usually the reason to adopt it.

## The Danger of New Attempts

In the test, they were perfect. With a service **overloaded**, they are gasoline: more requests for whoever already cannot handle them. And they multiply. Three services in a chain, each one making up to 3 attempts, can turn 1 request into **27**.

- Try again in **one** layer only: in the code or in the mesh.
- Only what can be repeated. A payment needs an [idempotency key](idempotency).
- Limit it: at most 10% to 20% of additional requests.

## What It Costs

- **Memory**: 28 MB per proxy in my test, with a tiny configuration. With 300 copies, that is more than 8 GB, and in a large mesh each one uses more.
- **One more suspect** in every incident: was it the application, or the proxy?
- **Updates** of a central part, through which everything passes.

To reduce this, Istio has the *ambient* mode: one proxy per machine takes care of the encryption, and another one, optional, of the HTTP rules. Cilium does part of the work in the kernel.

## Do You Need It?

| Situation | Suggestion |
|---|---|
| Up to about 10 services | a library with timeout and new attempts |
| One language only | a shared library |
| Only encryption between machines | Cilium or WireGuard |
| Many teams and languages, with a rule of mutual identity | service mesh |
| Without Kubernetes and without a platform team | not now |

And a mesh does not fix the design. If one request passes through 12 services, it only shows it more clearly.

## The Sidecar Without the Mesh

The pattern is useful by itself: a container beside the application to collect logs, renew a secret or connect to the database. Kubernetes has its own support: they start before the application and end after.

## Trade-offs

- **Mesh**: the same rules for all languages, and one more complex system.
- **Library**: simple and quick, and each language needs its own, updated in each service.
- **Nothing**: right for a few services. Most companies are here.

## Interview Questions

- What did the proxy do without the code changing?
- How can new attempts worsen an incident?
- Why is an identity by certificate better than by IP?
- With 6 services in one language, what would you use?

## References

- [Istio — Architecture (Data Plane and Control Plane)](https://istio.io/latest/docs/ops/deployment/architecture/)
- [Envoy Proxy — What is Envoy?](https://www.envoyproxy.io/docs/envoy/latest/intro/what_is_envoy)
- [Kubernetes Documentation — Sidecar Containers](https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/)
- William Morgan, "Service Mesh: A Critical Component of the Cloud Native Stack" (originally published on the Buoyant blog, republished by CNCF, 2017)
