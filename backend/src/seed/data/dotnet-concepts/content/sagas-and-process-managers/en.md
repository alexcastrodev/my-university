---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

An order reserves stock, charges the card and ships. Each step is in a different service, with its own database, so there is no transaction that covers all three. A **saga** solves this with a sequence of local transactions, each with a **compensation** that undoes its effect if a later one fails.

The name comes from Garcia-Molina and Salem, in 1987, who wanted to break up long transactions inside a single database. The guarantee is the same today: either all the steps complete, or the compensations run.

A `try/catch` seems to do that, and it does not. This concept shows where it fails and builds a **process manager**: an object with persisted state that knows which step comes next. The outputs come from .NET 11.

## Use Cases

- **A purchase, a trip, an account opening**: several services, with payment in the middle.
- **Processes that last hours or days**, waiting for a person or a partner.
- **Undoing in a controlled way** when an external step fails.

## Deep Dive

### Why `try/catch` is not enough

```csharp
await stock.ReserveAsync(orderId);
try
{
    await payments.ChargeAsync(orderId);
    await shipping.ShipAsync(orderId);
}
catch
{
    await stock.ReleaseAsync(orderId);
    throw;
}
```

It handles an exception. It does not handle the process dying, which happens at every deploy. Interrupted after the charge:

```
reservations=1  charges=1  shipments=0  refunds=0  releases=0
```

The customer paid, nothing was shipped, and no one knows. The state was in local variables.

### Persisted state

The process becomes a state machine, and each transition is recorded:

```
Started -> Reserved -> Charged -> Completed
                          |
                          v (shipping failed)
                      Refunding -> Releasing -> Cancelled
```

```csharp
public async Task RunAsync(string id, CancellationToken ct)
{
    while (true)
    {
        var state = await store.LoadAsync(id, ct);
        var next = state switch
        {
            "Started"   => await Do(() => stock.ReserveAsync(id), "Reserved"),
            "Reserved"  => await Do(() => payments.ChargeAsync(id), "Charged"),
            "Charged"   => await TryShipAsync(id) ? "Completed" : "Refunding",
            "Refunding" => await Do(() => payments.RefundAsync(id), "Releasing"),
            "Releasing" => await Do(() => stock.ReleaseAsync(id), "Cancelled"),
            _           => null,
        };
        if (next is null) return;
        await store.SaveAsync(id, next, ct);
    }
}
```

When the application starts, a background service looks for the sagas that have not finished and calls `RunAsync`. The process was killed at each possible point, with and without a shipping failure:

| Shipping | Killed at | Final state | Effects |
|---|---|---|---|
| works | any point | `Completed` | 1 reservation, 1 charge, 1 shipment |
| fails | any point | `Cancelled` | 1 reservation, 1 charge, 1 refund, 1 release |

The compensations run in the reverse order, and they are steps like any other: they are also resumed.

### Each step needs to accept being repeated

Between charging and recording `Charged` there is an instant. If the process dies there, the step runs again when it comes back:

```
without an idempotency key:   charges = 2
with the key:                 charges = 1
```

The saga guarantees **at least once**. It is the receiver that turns it into exactly one effect, with a key that is always the same for that step: `"{orderId}:charge"`. See `transactional-outbox-inbox-and-idempotent-consumers`.

### Two messages at the same time

In a saga driven by messages, "paid" and "reserved" may arrive together, in two instances. Each one reads the state, changes its part and saves:

| Saving | Result |
|---|---|
| no version check | `paid=0 reserved=1`: one update was lost, and the saga **stops forever** |
| with a version check | the second detects the conflict, reads again: `paid=1 reserved=1` |

In EF Core, it is a concurrency token:

```csharp
modelBuilder.Entity<OrderSaga>().Property(s => s.Version).IsConcurrencyToken();
```

And the handler tries again on `DbUpdateConcurrencyException`.

### What never arrives

A partner that does not respond leaves the saga waiting. Each waiting state needs a **deadline**: record when it expires and have a job that looks for the expired ones. Without that, the only one to notice is the customer.

### Orchestration or choreography

- **Orchestration** is what was done here: one place knows the entire flow and gives the orders.
- **Choreography** has no center: each service reacts to the events of the others. It works with two or three steps. With more, no one can say where an order is, because the flow is not written anywhere.

### Ready-made libraries

Writing it by hand is good for understanding. In production, timeouts, retries and correlation by message are already solved in MassTransit (state machines), NServiceBus, Wolverine or, in Azure, Durable Functions. Check the license before choosing: some have become commercial.

## Trade-offs

- **There is no isolation.** Between the charge and the refund, others see the order as paid. Use an intermediate state visible to everyone (`Pending`), and do not promise what can be undone.
- **Compensating is not undoing.** A refund appears on the statement next to the charge. An e-mail sent does not come back. Put the irreversible step last.
- **And if the compensation fails?** It has no compensation. Try again with an increasing interval and, after a limit, call a person. This path needs a screen or an alert.
- **Prefer not to need it.** If the steps are in the same database, one transaction solves it. A saga is the price of having separated the services, and sometimes the right answer is to bring them together.

## Documentation Links

- [Sagas, Garcia-Molina and Salem, SIGMOD 1987](https://www.cs.cornell.edu/andru/cs711/2002fa/reading/sagas.pdf) (paper)
- [Saga design pattern, Azure Architecture Center](https://learn.microsoft.com/en-us/azure/architecture/patterns/saga) (doc)
- [Handling concurrency conflicts in EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/concurrency) (doc)
