---
version: 1.1
updatedAt: 2026-12-24
title: "The Saga Pattern"
description: "An order that passes through three services and fails in the third. Without saving the progress, 447 of 1,000 orders stopped halfway after crashes. With it, none. How to undo, what cannot be undone, and the order of the steps."
difficulty: Advanced
readingTime: 7
tags:
  - Distributed Systems
  - Microservices
  - Data Consistency
  - Event-Driven Architecture
  - Fault Tolerance
prerequisites:
  - label: "Transactions, ACID, and Isolation Levels"
    slug: transactions-acid-and-isolation-levels
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
related:
  - label: "Distributed Transactions and Two-Phase Commit"
    slug: distributed-transactions-and-two-phase-commit
  - label: "The Transactional Outbox Pattern"
    slug: outbox-pattern
  - label: "Event Sourcing and CQRS"
    slug: event-sourcing-and-cqrs
  - label: "Idempotency in Distributed Systems"
    slug: idempotency
---

## Overview

An order reserves stock, charges the card and requests delivery, each one in a different service. In my test, the process went down at random moments. Of 1,000 orders, **447 stopped halfway**: customers charged without a delivery, products stuck. Saving the progress and continuing later, **none** did.

A saga divides a large operation into steps. Each step is confirmed in its own service. If one fails, the previous ones are undone by a contrary operation, called **compensation**.

```mermaid
flowchart LR
    A["Reserve stock"] --> B["Charge"]
    B --> C["Request delivery"]
    C -.->|"failed"| D["Refund"]
    D -.-> E["Release stock"]
```

## Two Ways to Organize

- **Orchestration**: one component knows all the steps and calls each service.
- **Choreography**: there is no boss. Each service listens to an event and publishes another one.

| | Orchestration | Choreography |
|---|---|---|
| To know where the order stopped | look in one place | join the logs of all |
| Add a step | change one place | change several services |
| Good for | three steps or more | two simple steps |

Start with orchestration. When something goes wrong at night, you will want to know which step it was in.

## The Code

```javascript
const steps = [
  { run: reserveStock, undo: releaseStock },
  { run: charge, undo: refund },
  { run: ship }
];

async function runSaga(id) {
  const saga = await load(id);
  if (['done', 'undone'].includes(saga.status)) return;

  while (saga.status === 'running' && saga.step < steps.length) {
    try {
      await steps[saga.step].run(id);
      saga.step++;
    } catch (error) {
      if (!(error instanceof BusinessError)) throw error;
      saga.status = 'undoing';
    }
    await save(saga);
  }

  while (saga.status === 'undoing' && saga.step > 0) {
    await steps[saga.step - 1].undo(id);
    saga.step--;
    await save(saga);
  }

  saga.status = saga.status === 'undoing' ? 'undone' : 'done';
  await save(saga);
}
```

Three things make this work:

1. **The progress is saved after each step.** If the process goes down, another one calls `runSaga` with the same `id`, and it continues from there.
2. **Each step can run twice.** The process can go down after charging and before saving. So all the steps and compensations need to be [idempotent](idempotency).
3. **There are two types of error.** "No balance" is an answer: undo. "The network failed" is not: try the same step again.

In the test there was a 10% chance of going down before and after each operation:

| | Complete | Undone | Halfway |
|---|---|---|---|
| Without continuing after the crash | 320 | 233 | **447** |
| Continuing the ones that stopped | 686 | 314 | **0** |

You need a task that looks for stopped sagas from time to time and continues them. Without it, saving the progress has no effect.

## Compensating Is Not Going Back in Time

Between the step and the compensation, other people used the data. An account had 100. The saga took 30, and then somebody deposited 50:

| Compensation | Balance |
|---|---|
| Writes the old value back | 100: **the deposit disappeared** |
| Adds the 30 again | 150 |

Compensate with the contrary operation, and never by saving the old value.

Some things have no compensation. An e-mail cannot be unsent, only followed by an apology. **Put these steps last.** The order that helps:

1. What can be undone: reserve, block a value.
2. What can fail and decides everything: charge.
3. What cannot be undone, but works if you insist: send the e-mail.

## Others See the Middle

A database transaction hides what is not finished. A saga does not: for some seconds, the stock is reserved and the payment does not exist yet.

Put a status in the data, such as `pending`, and show it. That way the screen says "processing your order" in place of a wrong piece of information.

And what if the compensation fails? Try again, for a long time. If it still does not work, warn a person. Include this in the project from the beginning.

## Trade-offs

- **Much more code** than one transaction: each step has its contrary, its status and its tests.
- **If the data is in the same database**, use a normal transaction. Maybe the services should not be separate.
- **Ready tools** such as Temporal save the progress and repeat the steps. They are worth it when there are many sagas.
- The number of crashes in this test is much larger than in real life. It serves to show the cases, and not their frequency.

## Interview Questions

- What happens if the process goes down after charging and before saving the progress?
- Why is writing the old value back a wrong compensation?
- Which steps should be last in a saga?
- When is a common transaction better?

## References

- [Hector Garcia-Molina and Kenneth Salem, "Sagas" (ACM SIGMOD Record, Vol. 16, No. 3, 1987)](https://dl.acm.org/doi/10.1145/38714.38742) — the original paper, written for long-lived database transactions, that introduced the sequence-of-transactions-plus-compensations model.
- Chris Richardson, [*Microservices Patterns*](https://www.manning.com/books/microservices-patterns) (Manning, 2018) — Chapter 4, "Managing transactions with sagas": orchestration vs. choreography, compensating transactions, and the isolation countermeasures (semantic lock, commutative updates, pessimistic view, reread value, version file).
- [Chris Richardson — "Pattern: Saga" (microservices.io)](https://microservices.io/patterns/data/saga.html)
- [Emily Fortuna, "Compensating Actions: Part of a Complete Breakfast (with Sagas)" (Temporal blog, 2023)](https://temporal.io/blog/compensating-actions-part-of-a-complete-breakfast-with-sagas) — a durable-execution engine's practical treatment of registering and running compensations.
