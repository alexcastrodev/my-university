---
version: 1.1
updatedAt: 2026-12-24
title: Horizontal vs. Vertical Scaling
description: "With 8 processes, a calculation went from 167 to 1,222 per second. Writing to the same row, it fell from 5,747 to 4,127. When more machines help, when they harm, and why a larger one is often the best answer."
difficulty: Beginner
readingTime: 4
tags:
  - Scalability
  - Fundamentals
  - Load Balancing
  - Infrastructure
prerequisites:
  - Basic client-server networking
  - Load Balancing Strategies
related:
  - Load Balancing Strategies
  - Stateless Services and Decoupling Compute from Data
  - CAP Theorem
---

## Overview

The system is slow. Do you buy a larger machine (**vertical**) or more machines (**horizontal**)? I increased the number of processes of a Node.js 24 server in two types of request:

| Processes | A heavy calculation | Changing the same row of the database |
|---|---|---|
| 1 | 167/s | **5,747/s** |
| 2 | 287/s | 5,097/s |
| 4 | 605/s | 5,084/s |
| 8 | **1,222/s** | 4,127/s |

The calculation grew 7 times. The second became **worse**: 8 processes dispute the same row, and more disputes do not make the row faster.

So the first question is not "how many machines?". It is "**where is the queue?**".

## The Two Paths

```mermaid
flowchart LR
    subgraph V["Vertical"]
      A["4 processors"] --> B["32 processors"]
    end
    subgraph H["Horizontal"]
      L["Balancer"] --> S1["4"]
      L --> S2["4"]
      L --> S3["4"]
    end
```

| | Vertical | Horizontal |
|---|---|---|
| Changes in the code | none | no state in the server |
| Limit | the largest machine for sale | the part that everybody shares |
| If one fails | everything stops | the others continue |
| Updating | with a stop | one at a time |

## Go Vertical First, in the Database

A server with 64 processors and 512 GB of memory exists in any cloud, and holds much more than people imagine. Dividing a database among machines brings changes that never end: see [Sharding](sharding-strategies-rebalancing-and-secondary-indexes).

In order: index and query, larger machine, copies for reading, and only then dividing.

## Go Horizontal in the Application

The servers of the application are easy to multiply, if they do not keep anything: see [Services Without State](stateless-services-and-decoupling). And have **at least two** from the beginning, even with little traffic. It is not for speed. It is to update and fail without stopping.

## The Part That Does Not Divide

If 5% of the work needs to be done by one at a time, 20 machines are not 20 times faster. The limit is 20 times with **infinite** machines (Amdahl's law), and with 20 it is 10 times.

And everything has a cost of coordinating. In the table, from 1 to 8 processes on the same row, the coordinating cost more than the work.

Before adding servers, count the **connections**. 30 servers with 20 connections each are 600 in PostgreSQL. Beyond some hundreds, use a PgBouncer.

## Automatic Scaling

It creates servers when the use rises, and removes them when it falls. Four adjustments:

- **Choose the right signal.** For processing, CPU at 60%. For queue workers, the size of the queue. CPU stays low when the server only waits for the database.
- **Rise quickly, descend slowly.** Otherwise it goes up and down all the time.
- **It does not solve an instant peak.** Starting takes from seconds to minutes. For the sale at 8 pm, increase it at 7:30 pm.
- **Put a maximum.** If the problem is the database, more servers make it worse, and an attack becomes an invoice.

## Trade-offs

- **Vertical**: immediate and simple, with a ceiling and a single point of failure.
- **Horizontal**: grows and tolerates failures, and requires code without state and a balancer.
- **Most use both**: many small servers in the application, and one large database.

## Interview Questions

- Why did more processes make the writing slower?
- What needs to change in the code to use several servers?
- Why have two servers with little traffic?
- When does automatic scaling make a problem worse?

## References

- [AWS — What Is Amazon EC2 Auto Scaling?](https://docs.aws.amazon.com/autoscaling/ec2/userguide/what-is-amazon-ec2-auto-scaling.html)
- [Google Cloud — Autoscaling groups of instances](https://cloud.google.com/compute/docs/autoscaler)
- [Kubernetes Documentation — Horizontal Pod Autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)
- Martin L. Abbott and Michael T. Fisher, *The Art of Scalability* (Addison-Wesley, 2nd Edition) — on the AKF Scale Cube and scaling axes
