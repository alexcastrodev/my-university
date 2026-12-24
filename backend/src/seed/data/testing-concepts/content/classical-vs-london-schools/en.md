---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Two experienced people can disagree about the same test: one replaces all the other classes with mocks, and the other uses the real ones. They follow two schools, called **London** and **classical**. This lesson explains what each one replaces, shows the effect with a measured example and gives a practical rule.

## Use Cases

- Understand a discussion in a review about "this is not a unit test".
- Decide if a class of yours should be real or a mock in a test.
- Agree on a standard for the team.

## Deep Dive

### The difference is in the word "isolated"

Both agree that a unit test is small, fast and isolated. They disagree on what to isolate:

| | London | Classical |
|---|---|---|
| Isolates | the class from the other classes | one test from another test |
| A "unit" is | one class | one behavior, with one or more classes |
| Replaces | almost all the dependencies | only what is shared or changes by itself |
| A failure shows | exactly which class | which behavior |

### What "shared or changes by itself" means

- **Shared:** one test leaves something that another one sees. Examples: a database, a file, a `static` field.
- **Changes by itself:** the clock, random numbers, the network.

A tax calculator of yours is neither. In the classical school, it enters the test for real.

### The same class, in the two styles

```java
// London
Taxes taxes = mock(Taxes.class);
when(taxes.on(9000)).thenReturn(1800);
var checkout = new Checkout(taxes);

// Classical
var checkout = new Checkout(new RealTaxes());
```

I changed the code in three ways and ran both (the details are in `four-pillars-of-a-good-unit-test`):

| Change | London | Classical |
|---|---|---|
| refactoring without an error | **fails** | passes |
| error in `Checkout` | fails | fails |
| error in `RealTaxes` | **passes** | fails |

London pointed to the class more precisely, but broke without a reason and did not see an error between the two classes.

### A practical rule

1. Your class, in memory: use the **real** one.
2. Database: use a **real** one, in a container (see `managed-vs-unmanaged-dependencies`).
3. Another company or team, e-mail, payment: use a **substitute**.
4. Time and random numbers: **receive** the value or a `Clock`.

## Trade-offs

- **In the classical style, one error can break many tests.** Run the tests frequently: the cause is in what you have just changed.
- **London helps to design from the outside in.** You define the interfaces before they exist. When the real classes are ready, exchange the mocks for them.
- **Do not rewrite everything because of the school.** Change the tests that break without a reason, when you touch them.

## Documentation Links

- Vladimir Khorikov, *Unit Testing Principles, Practices, and Patterns* (Manning, 2020) — Chapter 2 "What Is a Unit Test?", pp. 20-36 — book
- Kent Beck, *Test-Driven Development: By Example* (Addison-Wesley, 2002) — canonical classical-school reference — book
- Steve Freeman & Nat Pryce, *Growing Object-Oriented Software, Guided by Tests* (Addison-Wesley, 2009) — canonical London-school reference — book
