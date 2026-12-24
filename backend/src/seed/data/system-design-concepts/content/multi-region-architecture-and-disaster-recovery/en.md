---
version: 1.1
updatedAt: 2026-12-24
title: "Multi-Region Architecture and Disaster Recovery"
description: "We turned off the main region, and 673 orders already confirmed to customers disappeared. Waiting for the other region avoids this, and writes fell from 6,468 to 563 per second. How to choose how much to lose."
difficulty: Advanced
readingTime: 5
tags:
  - Reliability
  - Distributed Systems
  - Scalability
  - Replication
  - SRE
prerequisites:
  - label: "Single-Leader Replication"
    slug: single-leader-replication
  - label: "CAP Theorem"
    slug: cap-theorem
related:
  - label: "Multi-Leader and Leaderless Replication"
    slug: multi-leader-and-leaderless-replication
  - label: "SLIs, SLOs, and Error Budgets"
    slug: slos-slis-and-error-budgets
  - label: "Load Balancing Strategies"
    slug: load-balancing-strategies
  - label: "Circuit Breakers and Bulkheads"
    slug: circuit-breakers-and-bulkheads
---

## Overview

I put a PostgreSQL 18 in one "region" and a copy in another, with 40 ms of distance in each direction. During a stream of orders, I turned off the main one and promoted the copy:

| | Orders |
|---|---|
| Confirmed to the customers | 80,022 |
| In the copy | 79,349 |
| **Lost** | **673** |

The copy was healthy and less than a second behind. Even so, customers received "order confirmed", and the order does not exist.

It can be avoided: only confirm after the other region has it. This has a price:

| Writes per second | Without waiting | Waiting for the other region |
|---|---|---|
| 1 connection | 644 | **12** |
| 50 connections | 6,468 | 563 |
| 50 on the **same row** | 507 | **25** |

No configuration escapes this. The light takes time, and you choose between **losing a little** and **waiting always**.

## Two Numbers

Ask the business, before drawing:

- **RPO**: how much data can be lost? "The last 5 seconds."
- **RTO**: how long can it be stopped? "One hour."

| Strategy | Loses | Returns in | Cost |
|---|---|---|---|
| Backup in another region | hours | hours | very low |
| Database copied, servers off | seconds | tens of minutes | low |
| Everything on, waiting | seconds | minutes | almost double |
| Both serving | seconds or nothing | seconds | double, and complex code |

The first line is enough for most companies, **if the backup has already been restored once**. The times are typical orders of magnitude: measure yours.

```mermaid
flowchart LR
    U["Users"] --> D["DNS"]
    D --> A["Region A: writes"]
    D -.->|"if A falls"| B["Region B: waiting"]
    A -->|"copy, 40 ms"| B
```

## First, Several Zones

A region has several **zones**: separate buildings, 1 or 2 ms from each other. Waiting for a copy at this distance costs little, and protects from fire, energy and network of a building.

Do this first. Another region only protects from what affects **all** the zones, which is rarer, but happens: in October 2025, a DNS fault in a database service affected a large part of a region of AWS for hours.

## Who Presses the Button

Automatic change seems obvious, and is dangerous. If the regions only stop **talking to each other**, the two think that the other died and both accept orders. Later, there are two different histories, and nobody can join them.

- Within a region: automatic, with a majority of three votes.
- Between regions: many companies prefer **a person** to decide, with **one command** to execute.

## What Is Usually Forgotten

The database went, and even so the site does not return:

- **Passwords and certificates** existed only in region A.
- **The images** of the containers too.
- **Login** goes through A.
- **The limit of machines** in B is 10, and you need 80.
- **The DNS** was kept for one hour.
- **Files** sent by the users were not copied.
- The **page that explains the incident** was hosted in A.

You only discover it by testing. Change regions on purpose, on a Tuesday morning, and note the time. If you are afraid to do it, you already know the answer about the plan.

## Serving From Both

It gives speed to those who are far away, and the change is almost free. But two regions writing the same data create conflicts. The way out is that each piece of data has **one home**: customers from Europe write in Europe, those from Brazil in Brazil. See [Multi-Leader Replication](multi-leader-and-leaderless-replication).

## A Copy Is Not a Backup

A `DELETE` without `WHERE` reaches the other region in 40 ms. Keep backups in **another account**, that the credentials of production cannot delete.

## Trade-offs

- **Not waiting**: fast, and loses the last moments.
- **Waiting**: loses nothing, and each write pays the distance. If the other region falls, the writes stop, unless there is a third.
- **Several regions** also multiply the ways of failing. For many products, being stopped for two hours a year is cheaper.

## Interview Questions

- How did confirmed orders disappear with a healthy copy?
- Why did writes on the same row fall to 25 per second?
- What goes wrong in an automatic change if only the network between the regions falls?
- Why does the copy in another region not replace the backup?

## References

- [Site Reliability Engineering — Data Integrity: What You Read Is What You Wrote](https://sre.google/sre-book/data-integrity/) — Google SRE Book, Chapter 26 (references DiRT exercises validating restore procedures against SLOs)
- [The Site Reliability Workbook — Data Processing Pipelines](https://sre.google/workbook/data-processing/) — Google SRE Workbook, Chapter 13 (defines Disaster Recovery Testing (DiRT) and its use in simulating regional outages)
- [AWS Well-Architected Framework — Reliability Pillar](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/welcome.html) — Amazon Web Services
- [Disaster Recovery of Workloads on AWS: Recovery in the Cloud](https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/disaster-recovery-workloads-on-aws.html) — AWS Whitepaper, defines RTO/RPO and DR strategy tiers (backup and restore, pilot light, warm standby, multi-site active/active)
- [Architecting disaster recovery for cloud infrastructure outages](https://docs.cloud.google.com/architecture/disaster-recovery) — Google Cloud Architecture Center
