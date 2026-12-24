---
version: 1.1
updatedAt: 2026-12-24
title: The API Gateway
description: "A gateway is one entrance for many services. In the test, a header sent by the client was enough to enter as another user when the gateway did not clean it. Routes, login, joining answers and what not to put there."
difficulty: Intermediate
readingTime: 6
tags:
  - Microservices
  - API Design
  - Authentication
  - Networking
prerequisites:
  - REST APIs
  - Load Balancing Strategies
  - Basic client-server networking
related:
  - Load Balancing Strategies
  - Rate Limiting
  - Message Brokers: Queues vs. Log-Based Streaming
---

## Overview

The client sent the header `X-User-Id: 1`, and the service believed that it was user 1. There was a gateway in front, but it passed the header without touching it. This lesson shows what a gateway does and how to avoid this door left open.

An API gateway is one single entrance for several services. It receives the request, checks who is calling, applies limits, and sends it to the right service.

```mermaid
flowchart LR
    C["Client"] --> G["Gateway"]
    G -->|"/orders"| O["Orders"]
    G -->|"/files"| F["Files"]
    G -.->|"who is it?"| A["Login"]
```

I ran the tests with nginx and Node.js 24.

## What It Does

- **Routes**: `/orders` goes to one service and `/files` to another.
- **Checks the login** once, in place of repeating it in each service.
- **Limits requests**, as in [Rate Limiting](rate-limiting).
- **Hides the services**, which stay in a private network.

It is different from a load balancer, which divides requests between **equal** copies of one service. Many products do both.

## The Identity of the User

The gateway confirms the token and tells the service who the user is, in a header. The rule is: **the gateway always writes this header, and never repeats what came from outside**.

```nginx
location /orders/ {
    auth_request /check;
    auth_request_set $user_id $upstream_http_x_user_id;
    proxy_set_header X-User-Id $user_id;
    proxy_pass http://orders:3000/;
}

location = /check {
    internal;
    proxy_pass http://auth:3001/;
    proxy_pass_request_body off;
    proxy_set_header Content-Length "";
}
```

| Request | Gateway that only passes | Gateway above |
|---|---|---|
| Header `X-User-Id: 1`, without a token | enters as user 1 | `401` |
| Header `X-User-Id: 1`, with the token of user 7 | enters as user 1 | enters as user **7** |

This is not enough if the service can be reached by another way. Calling the service directly, the false header worked. So close the network, and let only the gateway reach the services. For more safety, the service can check the token too: verifying a signature took 44 microseconds.

## Login Is Not Permission

The gateway knows **who** the user is. Only the orders service knows if **this** order belongs to them. Check this in the service. If you leave it only in the gateway, user 7 can open `/orders/1` of another person.

There is another limit: a signed token (JWT) is valid until it expires, even if the user leaves or is blocked. Use a short duration, such as 15 minutes, or consult a list of blocked tokens.

## Joining Answers

A screen needs three services. The gateway can call the three and return one answer:

| How | Time |
|---|---|
| Three calls of 100 ms, one after the other | 312 ms |
| The three together | 103 ms |
| Three together, one of them stopped, with a deadline of 300 ms | 310 ms, with two answers |

Without a deadline, a stopped service holds the whole screen. Decide what to show when a part is missing.

If this joining starts to have business rules, take it out of the gateway. A service made for one type of screen is called *Backend for Frontend*.

## Trade-offs

- **It is a single point of failure.** If it goes down, everything goes down. Run at least two.
- **One more step** in each request.
- **It can become a bottleneck for the team**, if each change in a service depends on changing the gateway.
- **With two or three services**, an nginx with routes is enough. You do not need a large product.

## Interview Questions

- Why should the gateway overwrite the header with the user's identity?
- Why must the service still check if the order belongs to the user?
- What happens with a JWT when the user is blocked?
- What do you do if one of the three services of a screen does not answer?

## References

- [NGINX Documentation — API Gateway](https://www.nginx.com/learn/api-gateway/)
- [microservices.io — Pattern: API Gateway](https://microservices.io/patterns/apigateway.html)
- [IETF RFC 7519 — JSON Web Token (JWT)](https://datatracker.ietf.org/doc/html/rfc7519)
- Sam Newman, *Building Microservices* (O'Reilly, 2nd Edition) — Chapter on inter-service communication and gateways
