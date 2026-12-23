---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

An order is born, is paid, is shipped, is delivered. Or it is cancelled. In the code, this usually becomes a `status` column and dozens of `if`s spread around, each one with its own idea of what is allowed.

One day an order appears that is shipped **and** cancelled. The customer received the product and the money back.

A **state machine** is a pompous name for something simple: a list of the possible states, and of which one can go to which. This concept puts this list in only one place, and shows why the check in Java is not enough when two people click at the same time.

## Use Cases

- **Orders, payments, deliveries.**
- **Documents with approval**: draft, in review, published.
- **Accounts and subscriptions**: trial, active, late, closed.
- **Background jobs**: waiting, running, done, failed.

## Deep Dive

### Draw it before writing

```mermaid
stateDiagram-v2
    [*] --> NEW
    NEW --> PAID
    NEW --> CANCELLED
    PAID --> SHIPPED
    PAID --> CANCELLED
    SHIPPED --> DELIVERED
    DELIVERED --> [*]
    CANCELLED --> [*]
```

Five states could have 25 transitions. This drawing allows **5**. The other 20 are possible bugs, and the drawing raises questions that nobody had asked: can a shipped order be cancelled? And what if the delivery fails? Do it with whoever knows the business.

### The list in only one place

```java
enum Status {
    NEW, PAID, SHIPPED, DELIVERED, CANCELLED;

    private static final Map<Status, Set<Status>> NEXT = Map.of(
            NEW, EnumSet.of(PAID, CANCELLED),
            PAID, EnumSet.of(SHIPPED, CANCELLED),
            SHIPPED, EnumSet.of(DELIVERED),
            DELIVERED, EnumSet.noneOf(Status.class),
            CANCELLED, EnumSet.noneOf(Status.class));

    boolean canBecome(Status next) { return NEXT.get(this).contains(next); }
}
```

Whoever changes the status asks `canBecome`, and nobody writes their own `if`. A test goes through the 25 combinations and prints the allowed ones, to compare with the drawing.

### Two clicks at the same time

The warehouse ships, and the customer cancels, in the same second. The natural code reads the order, checks, and writes. I ran the two operations together on 2,000 paid orders:

| How it writes | Shipped **and** cancelled |
|---|---|
| read, check `canBecome`, write | **1,990 of 2,000** |
| `UPDATE` with the expected state | 0 of 2,000 |

In the first form, both read `PAID`, both are allowed, and both write. The rule was right, and was applied to an old value. (I made the two start together on purpose. In production it is rare, and that is why nobody finds it in the test.)

In the second, the check goes together with the writing:

```sql
UPDATE orders SET status = 'SHIPPED' WHERE id = ? AND status = 'PAID';
```

If it changed 1 row, it is yours. If it changed **0**, someone got there before: read again and decide. The database guarantees that only one of the two wins. With JPA, `@Version` has the same effect: see `jpa-optimistic-and-pessimistic-locking`.

And do the actions **after** winning. Sending the "your order was shipped" e-mail before the `UPDATE` warns about something that may not have happened.

### The database as the last lock

```sql
CREATE TABLE orders (
    id       int PRIMARY KEY,
    status   text NOT NULL CHECK (status IN ('NEW','PAID','SHIPPED','DELIVERED','CANCELLED')),
    tracking text,
    CONSTRAINT shipped_has_tracking
        CHECK (status NOT IN ('SHIPPED','DELIVERED') OR tracking IS NOT NULL)
);
```

A typing error (`SHIPED`) and a shipped order without a tracking code were refused, wherever they came from: the application, a script, someone with access to the database at night.

An ordinary `CHECK` sees only the new row, so it does not know which state it came from. The transition is guaranteed by the conditional `UPDATE`.

### When each state has its own data

A single `Order` class has `payment` and `tracking` that are sometimes `null`, and each method starts by checking. With a type for each state, the question disappears:

```java
sealed interface Order {
    record New(int id) implements Order {
        Paid pay(String payment) { return new Paid(id, payment); }
    }
    record Paid(int id, String payment) implements Order {
        Shipped ship(String tracking) { return new Shipped(id, payment, tracking); }
    }
    record Shipped(int id, String payment, String tracking) implements Order {}
}

new Order.New(1).pay("p1").ship("BR1");   // ok
new Order.New(1).ship("BR1");             // error: cannot find symbol
```

Shipping without having paid **does not compile**. And whoever receives a `Paid` knows that the payment exists.

It is worth it where the rules are many and the state is known by the code. For an order that came from the database, you still need a `switch` to find out which one it is. Start with the `enum`, and move to this if the `null` checks bother you. It is the same idea as `parse-dont-validate`.

### Keep the history

The column says where the order is. It does not say how it got there. A table `order_event(order_id, from, to, at, by)`, written in the same transaction, answers "who cancelled this, and when?", which is the first question of customer service.

## Trade-offs

- **You do not need a library.** An `enum` and an `UPDATE` cover most cases. For processes of days, with timers and people in the middle, look at workflow tools.
- **Two independent subjects are two columns.** Payment and delivery have separate lives. Putting them together gives `PAID_SHIPPED`, `PAID_NOT_SHIPPED`, and the number of states explodes.
- **Avoid booleans.** `paid`, `shipped` and `cancelled` as three columns allow 8 combinations, and most of them make no sense.
- **A new state is a migration.** Old code does not know it. First deploy the version that understands it, and afterwards start writing it.
- **Leave a way out for people.** Reality breaks rules, and customer service will need to correct an order. Make an operation for this, with a reason and a record, or they will do it directly in the database.

## Documentation Links

- [PostgreSQL 18: Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html) - doc
- [PostgreSQL 18: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html) - doc
- [JEP 409: Sealed Classes](https://openjdk.org/jeps/409) - doc
