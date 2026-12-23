---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Replace an old system in parts, with it running, without a big rewrite that takes two years. Two techniques work together: **strangler fig**, which moves the traffic a little at a time, and **characterization tests**, which record what the old code does before you touch it.

## Use Cases

- A system that nobody dares to change, without tests and without documentation.
- Leaving a monolith, an old framework or an external supplier.
- Rewriting a calculation function full of exceptions that nobody remembers.

## Deep Dive

### The strangler fig

Martin Fowler took the name from a plant that grows around a tree until it takes its place. In software:

```mermaid
flowchart LR
    U[Users] --> F[Facade]
    F -->|"/invoices"| N[New]
    F -->|the rest| L[Legacy]
```

1. Place a facade in front of the old system: a proxy, a gateway, or an interface in the code. It only passes everything on. Deploy it.
2. Choose **one** small part and write it anew.
3. Divert this part in the facade. If it goes wrong, divert it back: it is one configuration.
4. **Delete** the old part.
5. Repeat.

At any moment there is a system that works. If the budget ends in the middle, what was done has value. In a full rewrite, nothing has value before the end.

### Characterization test

The old code does not have a specification. **It is** the specification, including the bugs that someone depends on. A characterization test, a term by Michael Feathers, does not say what the code should do. It records what it does.

The function to be replaced:

```java
public static String fee(int age, double amount, String country) {
    double f = 0;
    if (country != null && country.equals("PT")) {
        if (age < 18) f = 0; else if (amount > 100) f = amount * 0.02; else f = 2;
    } else {
        f = amount * 0.03; if (age > 65) f = f / 2; if (f < 1) f = 1;
    }
    if (amount < 0) f = -f;
    return String.valueOf(Math.round(f * 100) / 100.0);
}
```

And a cleaner version, which looks equal:

```java
double f = "PT".equals(country)
    ? (age < 18 ? 0 : amount >= 100 ? amount * 0.02 : 2)
    : Math.max(1, amount * 0.03 * (age > 65 ? 0.5 : 1));
```

Instead of thinking of cases, generate the combinations, with the values around each limit of the code:

```java
for (int age : new int[]{0, 17, 18, 65, 66, 90})
    for (double amount : new double[]{-50, 0, 1, 33, 34, 99.99, 100, 100.01, 5000})
        for (String country : new String[]{"PT", "pt", "BR", null})
            assertEquals(Legacy.fee(age, amount, country), New.fee(age, amount, country));
```

**216 cases, 22 differences.** All of them with a negative amount: the last `if`, of the refunds, was forgotten. The review did not see it, because the code "looks equal". The exchange of `>` for `>=`, which looks suspicious, made no difference: 2% of 100 is exactly 2.

The JaCoCo report and the mutants of PIT help to find which combinations are missing (see `mutation-testing-with-pit`).

### When the output is large

Save it in a file, check it into Git, and compare on each execution. This is the **golden master**, or approval test. Remove what varies (dates, ids) before comparing.

### In production: compare without risk

The real data has cases that nobody imagined. Run both, answer with the old one, and record the differences:

```java
var old = legacy.fee(request);
executor.submit(() -> {
    var fresh = newService.fee(request);
    if (!fresh.equals(old)) log.warn("difference {} {} {}", request.id(), old, fresh);
});
return old;
```

This only works for **reading** or calculation. If the new one writes, charges or sends an e-mail, the effect happens twice.

When a week passes without a difference, divert 1% of the users, then 10%, then everybody.

### The data is the difficult part

While the two systems live together, who owns each table? Choose **only one** to write to each piece of data. The other reads, through an API or through replication of the changes (see `change-data-capture`). Two systems writing to the same table is the most common way of stopping the migration in the middle.

### A bug that was found: fix it now?

No. Reproduce the behavior, with a test that has the bug in its name, and fix it later, in a separate change. If you change the platform and the behavior together, nobody knows which one caused the difference.

## Trade-offs

- **Two systems for a time.** Double operation, and the facade is one more point of failure.
- **The end needs a date.** The last 20% is what nobody wants to do, and many migrations stop there, forever with two systems.
- **A characterization test freezes bugs.** Delete it, or exchange it for tests of intention, when the new code is the only one.
- **For something small, rewrite.** If it fits in one or two weeks and has tests, the facade costs more than the exchange.

## Documentation Links

- [Martin Fowler: Strangler Fig](https://martinfowler.com/bliki/StranglerFigApplication.html) - doc
- [Michael Feathers: Characterization Testing](https://michaelfeathers.silvrback.com/characterization-testing) - doc
