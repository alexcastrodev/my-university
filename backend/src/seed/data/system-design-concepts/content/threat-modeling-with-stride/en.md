---
version: 1.0
updatedAt: 2026-12-23
title: "Threat Modeling with STRIDE"
description: "Finding security flaws in the drawing, before there is code. The four questions, the diagram with trust boundaries, and STRIDE applied to a password reset, where a single request header made the link in the email point to the attacker's domain."
difficulty: Intermediate
readingTime: 11
tags:
  - Security
  - Architecture
  - Process
prerequisites: []
related:
  - label: "Authentication and Authorization at Scale"
    slug: authentication-and-authorization-at-scale
  - label: "Software Supply Chain and CI/CD Security"
    slug: software-supply-chain-and-ci-cd-security
  - label: "Rate Limiting"
    slug: rate-limiting
---

## Overview

A scanner finds a vulnerable library and a badly written query. It does not find the export endpoint that nobody protected, or the password reset that trusts the wrong data, because in these cases the code does exactly what was asked. The mistake is in the **design**.

**Threat modeling** is looking for these flaws in the drawing, when correcting them still means erasing a line. Adam Shostack sums it up in four questions, and the Threat Modeling Manifesto adopted them:

1. **What are we working on?** A diagram.
2. **What can go wrong?** A list of threats. This is where STRIDE comes in.
3. **What are we going to do about it?** A decision for each one.
4. **Did we do a good enough job?** A check that it was really done.

It does not require a security specialist. It requires the people who know the system, one hour, and a whiteboard.

## 1. The Diagram

The example is the "I forgot my password" of any system:

```mermaid
flowchart LR
    U["Person<br/>(or attacker)"]
    subgraph T["our network"]
      A["API"]
      D[("Database")]
      Q["Email queue"]
    end
    M["Email provider"]
    U -->|"1. email"| A
    A -->|"2. token"| D
    A -->|"3. link"| Q
    Q -->|"4. message"| M
    M -.->|"5. link"| U
    U -->|"6. token + new password"| A
```

What matters are the **trust boundaries**: the points where data passes from someone you do not control to someone you do, or the other way around. Here there are two: the person to the API, and us to the email provider. Threats concentrate on the arrows that cross them.

Draw what exists, not what should exist. If there is an old service that also reads that table, it goes in the drawing.

## 2. STRIDE: What Can Go Wrong

STRIDE is a list of six types of threat, created at Microsoft. Each one is the opposite of a property that you want:

| Letter | Threat | Property violated | The question |
|---|---|---|---|
| **S** | Spoofing | Authentication | Can someone pass for another person or system? |
| **T** | Tampering | Integrity | Can someone change data along the way or at rest? |
| **R** | Repudiation | Proof | Can someone do it and deny it, without us being able to show it? |
| **I** | Information disclosure | Confidentiality | Can someone see what they should not? |
| **D** | Denial of service | Availability | Can someone stop it, or make it expensive? |
| **E** | Elevation of privilege | Authorization | Can someone do more than they are allowed to? |

Go through the arrows that cross a boundary and ask the six questions of each one. In the password reset:

| | Threat |
|---|---|
| **S** | The link in the email is built from the `Host` header, which the attacker chooses |
| **T** | The last request carries the token **and** the email, and the server uses the email |
| **R** | The password was changed, and there is no record of when, from where, or by which token |
| **I** | "Email not found" tells who is a customer |
| **D** | A thousand requests for the same person: a full inbox, and the email bill |
| **E** | An ordinary support agent can start the reset of an administrator |

### The first one, for real

It seems far-fetched, so it is worth seeing. The usual Spring code to build the link:

```java
ServletUriComponentsBuilder.fromCurrentContextPath().path("/reset/{t}").buildAndExpand(token)
```

And three requests to the same application (Spring Boot 4.2):

| Request | Link that goes in the email |
|---|---|
| normal | `http://localhost:8080/reset/TOKEN` |
| `Host: evil.example` | `http://evil.example/reset/TOKEN` |
| `X-Forwarded-Host: evil.example`, with `server.forward-headers-strategy=framework` | `http://evil.example/reset/TOKEN` |

The attacker asks to reset **your** password, sending this header. You receive a legitimate email, from the real company, and click. The token goes to the attacker.

No scanner complains: the function does what the documentation says. The question "who chooses this value?" finds it in a minute.

## 3. What to Do About Each One

There are four possible answers, and all are valid **if written down**:

- **Reduce:** put a control in place.
- **Eliminate:** remove the part that creates the threat.
- **Transfer:** leave it with someone who does it better, such as an identity provider.
- **Accept:** someone with the authority to do so signs it, with the reason.

| Threat | Decision |
|---|---|
| S: `Host` | **Eliminate:** the address comes from the configuration, never from the request |
| T: email in the request | **Eliminate:** the token alone says who the person is |
| R: no record | Reduce: audit event, and a notice to the person by email |
| I: "not found" | Reduce: always the same answer, and the sending in the background, so that the time is also the same |
| D: a thousand requests | Reduce: limit per account and per IP (see Rate Limiting) |
| E: administrator | Reduce: administrators only reset with a second factor |

Notice that the two best corrections **removed** something. In the drawing this is cheap. In production, "stop accepting the email in the request" is a change of contract.

To choose the order, "how easy is it" and "how bad would it be", each with high, medium or low, is enough. Formulas with decimal places give an impression of precision that nobody has.

## 4. Did It Work?

A decision that does not become a task was just a conversation. Each threat to be reduced becomes a **ticket** and, whenever possible, a **test**:

```java
@Test
void resetLinkIgnoresTheHostHeader() {
    requestReset("ana@example.com", header("Host", "evil.example"));
    assertThat(lastEmail().body()).contains("https://app.example.com/reset/");
}
```

Keep the diagram and the table in the repository, next to the code. Look at them again when an arrow that crosses a boundary appears or changes: a new integration, a new type of user, new sensitive data. It does not need to be on a fixed date.

## How to Run the First Session

1. **Choose something small**, that is about to be built. "The whole system" does not end.
2. **Call 3 to 5 people**, including someone from operations or support. They know how it is really used.
3. **15 minutes** drawing, **30** asking the questions, **15** deciding.
4. During the questions, **do not discuss solutions.** Write it down and move on, or you will spend the hour on the first threat.
5. Leave with at most five tasks, with an owner.

Common mistakes: starting with the list of tools, drawing 40 boxes, and only imagining the external genius. An ex-employee with a valid password and a curious customer are more likely.

## Trade-offs

- **STRIDE is a reminder, not a proof.** It helps not to forget a type of threat. It does not guarantee that you have found all of them.
- **It does not cover privacy well.** Collecting more data than necessary does not appear in any of the six letters. For that there is LINDDUN, similar and focused on privacy.
- **Per element or per arrow?** Asking the six questions for every box produces a long and repetitive list. Starting with the arrows that cross a boundary finds what matters sooner.
- **It does not replace** scanners, review or a penetration test. Each one finds what the others do not see.
- **The cost is people's time.** For a change of text on a screen, it is not worth it. For login, payment, file upload or a new integration, one hour is cheap.

## Interview Questions

- What is a trust boundary, and why start there?
- Apply STRIDE to a file upload. Which threat would you handle first?
- Why does a scanner not find the `Host` header problem?
- When is accepting a risk the correct decision, and who should make it?
- How would you know that the threat model of six months ago is still valid?

## References

- [Adam Shostack, "Threat Modeling: Designing for Security" (Wiley, 2014)](https://shostack.org/books/threat-modeling-book)
- [Threat Modeling Manifesto](https://www.threatmodelingmanifesto.org/)
- [OWASP: Threat Modeling Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Threat_Modeling_Cheat_Sheet.html)
- [Microsoft: STRIDE threat categories](https://learn.microsoft.com/en-us/azure/security/develop/threat-modeling-tool-threats)
