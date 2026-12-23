---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

"The card was declined" is not a failure of the program. It happens every day, the screen has a message for it, and whoever calls the method **needs** to deal with it.

With an exception, nothing says this. The signature is `Payment pay(Order o)`, and the caller finds out that there is a refusal when it appears in production. With `sealed` and `switch`, Java now has another way: returning the refusal as one more possible answer, and letting the compiler charge for it.

This concept shows how to do it, how much each form costs, and the trap that the transactions of Spring hide.

## Use Cases

- **Business refusals**: no balance, coupon expired, seat taken.
- **Validation** that needs to return several reasons.
- **Reading files or messages**, where a bad line is normal and cannot stop the rest.
- **Integrations** in which each type of refusal asks for a different action.

## Deep Dive

### The type tells the truth

```java
sealed interface Result {
    record Paid(String id) implements Result {}
    record Declined(String reason) implements Result {}
    record LimitExceeded(int max) implements Result {}
}

String text(Result result) {
    return switch (result) {
        case Result.Paid(var id) -> "paid " + id;
        case Result.Declined(var reason) -> "declined: " + reason;
        case Result.LimitExceeded(var max) -> "limit " + max;
    };
}
```

Whoever calls receives a `Result`, and cannot get to the `id` without going through the `switch`. There is no `default`, and this is on purpose.

Next month someone adds a new case, or forgets one. I took `LimitExceeded` out of the `switch`:

```text
error: the switch expression does not cover all possible input values
```

Each place that needs to decide something shows up when compiling. With a `default`, or with an exception, all of them would keep quiet.

### Which one to use

Ask: **does whoever calls directly have something to do about it?**

| Situation | Form |
|---|---|
| the caller decides what to do, and it is part of the normal day | value |
| may not exist, with no reason to explain | `Optional` |
| a bug: null argument, impossible state | exception |
| infrastructure: database down, disk full | exception |

In the last two, almost nobody in the middle of the path knows what to do. The exception goes up by itself to whoever handles it at the top, and it is good at that. Turning everything into a value forces ten methods to pass on an error that is not theirs.

### The cost

Creating the error and delivering it to the caller, with the stack at different depths:

| Extra calls on the stack | Value | Exception | Exception without a stack trace |
|---|---|---|---|
| 5 | 22 ns | 1,052 ns | 237 ns |
| 50 | 26 ns | 2,780 ns | 993 ns |
| 200 | 401 ns | 8,317 ns | 4,176 ns |

Most of the cost of an exception is writing down the stack, and it grows with the depth. In a Spring application, this is easily more than 50 calls.

Does it matter? For a card refused after 200 ms of network, no. For validating a million lines of a file, 3 seconds against almost nothing. Choose for clarity, and use the cost as a tiebreaker. (It is a simple measurement, with a loop. To decide something based on nanoseconds, use JMH.)

### The trap: the transaction commits

```java
@Transactional
public Result pay(Order order) {
    orders.save(order);
    if (!gateway.accepts(order)) return new Result.Declined("no funds");   // the order was saved
    ...
}
```

`@Transactional` undoes when an **exception** passes through it. A returned value is a success for it. I tested three methods that write a row and then refuse:

| Method | Was the row saved? |
|---|---|
| returns `Declined` | **yes** |
| marks for rollback and returns `Declined` | no |
| throws an exception | no |

Whoever changes from exception to value in a service with a transaction introduces this bug without any test complaining, if the test only looks at the return.

The best way out is order: **decide first, write afterwards**. If it is not possible, mark it:

```java
TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
return new Result.Declined("no funds");
```

### Do not create a library

It is tempting to write a generic `Result<T, E>`, with `map`, `flatMap` and `recover`. In languages with their own syntax for this, it is great. In Java, it becomes a chain of lambdas that nobody can debug. A `sealed` type for each operation, with names of the business, says more and needs nothing.

And whoever receives a `Result` can **ignore** it, by calling the method without looking at the return. The compiler does not complain. Error Prone has the `@CheckReturnValue` annotation for this.

## Trade-offs

- **It is not to replace exceptions.** It is to take out of them what was never exceptional.
- **It needs Java 21 or later** to be comfortable, with patterns in the `switch`.
- **Each new case breaks whoever uses it.** Inside the same system this is the advantage. In a published library, it is an incompatible change.
- **Crossing layers has a cost.** If the refusal has to go up through five methods, an exception of the business may be simpler.
- **Be consistent.** Half of the services returning values and half throwing, with no criterion, is worse than either one. Write down the rule of the table, and follow it.

## Documentation Links

- [JEP 409: Sealed Classes](https://openjdk.org/jeps/409) - doc
- [JEP 441: Pattern Matching for switch](https://openjdk.org/jeps/441) - doc
- [Spring Framework: Rolling Back a Declarative Transaction](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/rolling-back.html) - doc
