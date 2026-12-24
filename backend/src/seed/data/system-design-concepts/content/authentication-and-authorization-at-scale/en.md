---
version: 1.1
updatedAt: 2026-12-24
title: "Authentication and Authorization at Scale"
description: "A token made for the photo service entered the order service, because one option was missing. Checking a signed token took 123 microseconds, and looking up a session in the database, 106. How to choose, and what to check."
difficulty: Advanced
readingTime: 5
tags:
  - Security
  - Distributed Systems
  - Microservices
  - API Design
  - Authentication
prerequisites:
  - label: "The API Gateway"
    slug: api-gateway
  - label: "Rate Limiting"
    slug: rate-limiting
related:
  - label: "The API Gateway"
    slug: api-gateway
  - label: "Distributed Tracing and Observability"
    slug: distributed-tracing-and-observability
  - label: "Service Mesh and the Sidecar Pattern"
    slug: service-mesh-and-sidecar-pattern
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
---

## Overview

I gave different tokens to the order service:

| Token | Checking only the signature | Checking everything |
|---|---|---|
| Right | accepted | accepted |
| Made for the **photo service** | **accepted** | refused |
| With the content changed | refused | refused |
| Without a signature (`alg: none`) | refused | refused |

The second one has a true signature. It was made by the same login server, for the same user, for another purpose. Whoever checks only the signature lets it in, and then the photo service, if it is attacked, can use the tokens it receives to read orders.

Two different questions:

- **Authentication**: who are you?
- **Authorization**: can you do this, to this?

## Session or Token

I measured both, on the same machine, with Node.js 24:

| | Time | Size | Leaving takes effect |
|---|---|---|---|
| Session in PostgreSQL | 106 µs | 43 characters | immediately |
| Session in Redis | 66 µs | 43 characters | immediately |
| Signed token (ES256) | 123 µs | 266 characters | **when it expires** |

"JWT is faster because it does not go to the database" did not happen here. With the database on another machine, add the network to the sessions, usually less than 1 ms. The true advantage is another: a service can check **without depending** on the database of the login.

- **One application with a site**: use a session in an `HttpOnly`, `Secure`, `SameSite` cookie.
- **Many services, or several companies**: a signed token that lasts minutes, and a second one to renew, which can be cancelled.

## Checking a Token

```javascript
import { createRemoteJWKSet, jwtVerify } from 'jose';

const keys = createRemoteJWKSet(new URL('https://id.example.com/jwks.json'));

export async function authenticate(token) {
  const { payload } = await jwtVerify(token, keys, {
    issuer: 'https://id.example.com',
    audience: 'orders-api',
    algorithms: ['ES256'],
  });
  return payload.sub;
}
```

- **`audience`**: is it for me? It is the one from the table.
- **`issuer`**: who made it?
- **`algorithms`**: accept only what you use. Never let the token choose.

The public keys are fetched and kept by the library, which looks for new ones when they change.

## Signing In With Another Company

*OAuth 2.0* gives **permission**: "this app can read my calendar". *OpenID Connect* adds **identity**: "this is Ana". For "sign in with...", it is the second.

```mermaid
sequenceDiagram
    participant A as Application
    participant U as Browser
    participant L as Login
    A->>U: go to the login, with the hash of a secret
    U->>L: password or passkey
    L->>U: return with a code
    U->>A: code
    A->>L: code + secret
    L-->>A: tokens
```

The secret created at the beginning is **PKCE**: whoever steals the code does not have it. Use it always. Do not use the old flows, which sent the token in the address or asked for the password in the application.

## Can You See This Document?

The most common security error in APIs is simple: `/doc/7` shows document 7 to anyone who is logged in. Ask for the permission **together with the data**:

```sql
SELECT d.id, d.title
FROM doc d
JOIN member m ON m.org = d.org AND m.uid = $2
WHERE d.id = $1;
```

Whoever is not in the organization receives zero rows, and you answer 404. It took 113 µs, with 1 million documents. There is no moment between checking and reading, and no way to forget.

Do not put detailed permissions in the token: they change, and it keeps the old ones until it expires.

If the rules grow ("editors of the parent folder, except..."), there are ready systems inspired by Google's Zanzibar, such as OpenFGA and SpiceDB. They are one more system to operate. Start with a table.

## Between Services

"It came from the internal network, so it can" fails with the first machine invaded. Each service proves who it is, with a certificate or a token of its own, and each one checks the user again.

## Trade-offs

- **Session**: simple and cancelled at once, and all depend on where it is kept.
- **Token**: checked by anyone, and valid until it expires.
- **A ready login service** (Keycloak or a paid one): avoids errors that are expensive, and is one more dependency. Do not write your own password storage without a good reason.

## Interview Questions

- How did a token with a true signature enter the wrong service?
- What does JWT gain, if not speed?
- Why ask for the permission in the same query as the data?
- What does PKCE prevent?

## References

- [RFC 6749 — The OAuth 2.0 Authorization Framework](https://datatracker.ietf.org/doc/html/rfc6749) — IETF, October 2012
- [RFC 9700 — Best Current Practice for OAuth 2.0 Security](https://datatracker.ietf.org/doc/html/rfc9700) — IETF, January 2025
- [OpenID Connect Core 1.0 incorporating errata set 2](https://openid.net/specs/openid-connect-core-1_0.html) — OpenID Foundation
- [NIST SP 800-207 — Zero Trust Architecture](https://csrc.nist.gov/pubs/sp/800/207/final) — Rose, Borchert, Mitchell, Connelly; NIST, August 2020
- *[Zero Trust Networks: Building Secure Systems in Untrusted Networks](https://www.oreilly.com/library/view/zero-trust-networks/9781491962183/)* — Evan Gilman and Doug Barth, O'Reilly Media, 2017
- [Critical vulnerabilities in JSON Web Token libraries](https://auth0.com/blog/critical-vulnerabilities-in-json-web-token-libraries/) — Tim McLean, Auth0 blog
