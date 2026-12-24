---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A service that decides **and** acts is difficult to test: to check a rule of dates, you need to simulate the database and the e-mail. The solution is to separate the two: a function decides and returns what must be done, and the service only does it. This idea is known as "functional core, imperative shell".

## Use Cases

- Test a rule with many cases, without mocks.
- Reduce a service with dozens of tests that are difficult to read.
- Reuse the same rule in a job and in an endpoint.

## Deep Dive

I ran the example with JUnit 6.1.

### The part that decides

An invoice receives a reminder every seven days of delay:

```java
record Reminder(String email, String text) {}

class ReminderRules {
  static Optional<Reminder> decide(Invoice invoice, LocalDate today) {
    long days = ChronoUnit.DAYS.between(invoice.dueDate(), today);
    if (days <= 0 || days % 7 != 0) {
      return Optional.empty();
    }
    return Optional.of(new Reminder(invoice.email(),
        "Invoice %s is %d days late".formatted(invoice.id(), days)));
  }
}
```

It does not read a database, does not send anything and does not ask the time. It receives everything and returns the decision. The same input always gives the same output.

### The part that acts

```java
@Service
class ReminderService {
  private final InvoiceRepository invoices;
  private final Mailer mailer;

  ReminderService(InvoiceRepository invoices, Mailer mailer) {
    this.invoices = invoices;
    this.mailer = mailer;
  }

  void sendAll(LocalDate today) {
    invoices.findUnpaid().stream()
        .flatMap(invoice -> ReminderRules.decide(invoice, today).stream())
        .forEach(reminder -> mailer.send(reminder.email(), reminder.text()));
  }
}
```

There is no rule here. It searches, asks for the decision and sends.

### The tests

```java
@ParameterizedTest
@CsvSource({"0, false", "6, false", "7, true", "8, false", "14, true", "-7, false"})
void remindsEverySevenDays(int daysLate, boolean reminds) {
  var dueDate = LocalDate.of(2026, 12, 1);
  var invoice = new Invoice("A1", "ana@example.com", dueDate);

  var reminder = ReminderRules.decide(invoice, dueDate.plusDays(daysLate));

  assertEquals(reminds, reminder.isPresent());
}
```

Six cases in a few lines, without a mock. With the rule inside the service, each case would need a prepared repository and a `verify`.

The service needs only one or two tests, preferably with a real database, to prove that the parts are connected.

### How to separate an existing service

1. Find the `if` that matters and write down what it uses.
2. Create a function that receives **these values**, and not the repository.
3. Make it return what must be done: a record, an `Optional`, a list.
4. The service performs what came back.

In Java 21 or later, a `sealed interface` describes well several possible decisions, such as `Approve`, `Refuse` and `AskForDocument`, and the `switch` of the service forces you to treat all of them.

### When the decision needs to search for something in the middle

For example, you only consult the credit company if the value is high, because each consultation is paid. Two solutions:

- **Divide it into two decisions.** The first says whether you need to consult. The service consults. The second decides with the answer.
- **Search for everything before,** if it is cheap. The function becomes simpler.

Do not pass the repository to the function. It would go back to the start.

## Trade-offs

- **It does not serve for everything.** A service that only saves a form has no rule to separate. Leave it as it is.
- **Loading everything into memory has a cost.** To update a million rows, one `UPDATE` in the database is better than a pure function.
- **The value can change between the decision and the action.** If two processes act at the same time, protect the write with a lock or a version (`@Version`).

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020) — Chapter 6 "Styles of Unit Testing", Sections 6.3-6.5 "Understanding functional architecture" / "Transitioning to functional architecture and output-based testing" / "Understanding the drawbacks of functional architecture", pp. 128-149 — book
- [Javadoc — java.util.Optional](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Optional.html) — doc
