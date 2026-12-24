---
version: 1.1
updatedAt: 2026-12-24
title: "SLIs, SLOs, and Error Budgets"
description: "An error of 0.2% for the whole month spent double the budget, and the common alert never fired. One minute with 20% spent almost nothing, and woke everybody up. How to choose a goal and alert by what it costs."
difficulty: Intermediate
readingTime: 5
tags:
  - Reliability
  - Observability
  - SRE
  - Monitoring
  - Distributed Systems
prerequisites:
  - label: "Describing Performance: Latency, Response Time, and Percentiles"
    slug: describing-performance-latency-and-percentiles
  - label: "Reliability and Fault Tolerance: Faults vs. Failures"
    slug: reliability-and-fault-tolerance
related:
  - label: "Distributed Tracing and Observability"
    slug: distributed-tracing-and-observability
  - label: "Scalability and Maintainability: Load Parameters and the Operability-Simplicity-Evolvability Triad"
    slug: scalability-and-maintainability-principles
  - label: "Designing a Metrics Monitoring and Alerting System"
    slug: metrics-monitoring-and-alerting-system
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
---

## Overview

The usual alert: "warn if the errors pass 5%". I simulated a month of a service with a goal of 99.9%, in four situations:

| What happened | Budget spent | Alert of 5% |
|---|---|---|
| 0.2% of errors all month | **200%** | **never** |
| 5% for 3 hours | 21% | never |
| Everything stopped for 10 minutes | 23% | immediately |
| One minute with 20% | 0.5% | **woke everybody up** |

The worst of the four passed in silence. The most harmless one woke up the team. The alert looked at the size of the moment, and not at **how much it costs to the user**.

## Three Acronyms

- **SLI**, the measurement: the good requests divided by the valid ones.
- **SLO**, the goal: "99.9% in 30 days".
- **SLA**, the contract: what you pay if you do not comply. Always looser than the goal.

What remains of the goal is the **error budget**:

| Goal | Can fail in 30 days |
|---|---|
| 99% | 7 h 12 min |
| 99.9% | **43 min** |
| 99.99% | 4 min 19 s |

With 99.99%, by the time a person has woken up and opened the computer, the month is over. It is only possible with automatic recovery.

## Choosing the Measurement

Start from what the user is trying to do, and not from the servers. "CPU at 90%" is not a problem if the pages open.

> Of the attempts to finish a purchase, the fraction that answered without an error in less than 1 second.

This phrase defines the measurement. Put the time inside: for the user, slow is broken. And do not count as a fault what is an error of theirs, such as a wrong password.

Two or three are enough: finish the purchase, open the product, search.

## Alerting by the Speed of Spending

If the budget would end exactly at the end of the month, the speed is 1. At 14.4, it ends in two days. The SRE book from Google suggests:

| Speed | Looking at | It has already spent | Do |
|---|---|---|---|
| 14.4 | 1 hour (and the last 5 min) | 2% | wake somebody up |
| 6 | 6 hours (and the last 30 min) | 5% | wake somebody up |
| 1 | 3 days (and the last 6 h) | 10% | open a task |

In the same simulation:

| | Warned |
|---|---|
| 5% for 3 hours | after **17 minutes** |
| Everything stopped | immediately |
| 0.2% all month | on the third day, as a task |
| One minute with 20% | did not warn |

The short window exists for the alert to stop as soon as the problem ends.

With few requests, one error is already 5%. In this case, use a longer window or generate artificial requests.

## What the Budget Is For

It ends the discussion between "release faster" and "do not touch it":

```mermaid
flowchart LR
    A{"Is there budget?"} -->|"yes"| B["Release, experiment"]
    A -->|"no"| C["Fix what fails"]
    C --> A
    B --> A
```

It only works if it is agreed **before**, with the business, what happens when it ends. And budget left over every month is also a message: you may be too slow and careful, or the goal is too easy.

## Which Goal

- **Not 100%.** The user's connection fails more than that, and each nine costs much more.
- Look at the last three months and start a little below what you already have.
- **What you depend on limits you.** With a payment provider at 99.9%, your purchase does not reach 99.99%, unless it works without it.

## Trade-offs

- **A high goal**: more trust, and fewer deliveries.
- **Alert by speed**: fewer false calls, and more difficult to explain than "more than 5%".
- **For a small product**, one SLO on the main path is worth more than a panel with thirty.

## Interview Questions

- Why did the alert of 5% not see the worst case?
- What does a speed of 14.4 mean?
- What do you do when the budget ends?
- Why does 99.99% practically exclude human intervention?

## References

- [Chris Jones, John Wilkes, and Niall Murphy with Cody Smith — Google SRE Book, Chapter 4, "Service Level Objectives"](https://sre.google/sre-book/service-level-objectives/)
- [Steven Thurgood and David Ferguson with Alex Hidalgo and Betsy Beyer — Google SRE Workbook, Chapter 2, "Implementing SLOs"](https://sre.google/workbook/implementing-slos/)
- [Steven Thurgood with Jess Frame, Anthony Lenton, Carmela Quinito, Anton Tolchanov, and Nejc Trdin — Google SRE Workbook, Chapter 5, "Alerting on SLOs"](https://sre.google/workbook/alerting-on-slos/)
