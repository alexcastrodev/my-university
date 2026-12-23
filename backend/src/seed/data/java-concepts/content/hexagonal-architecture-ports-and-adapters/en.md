---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Keep the business rules without any dependency on the database, on HTTP or on a framework, and test them in milliseconds. This is **hexagonal architecture**, also called **ports and adapters**, described by Alistair Cockburn.

## Use Cases

- Testing the rule of a payment requires starting Spring, a database and a fake server.
- The same operation needs to be called by HTTP, by a queue and by a scheduled task.
- Changing the payment provider without touching the rules.

## Deep Dive

### The idea in one drawing

```mermaid
flowchart LR
    HTTP[HTTP controller] --> UC
    Q[Queue consumer] --> UC
    subgraph Inside
        UC[PayOrder] --> D[Order]
        UC --> P1([Orders])
        UC --> P2([Payments])
    end
    JDBC[JdbcOrders] -.implements.-> P1
    API[ProviderPayments] -.implements.-> P2
```

- **Port**: an interface that belongs to the inside and speaks the language of the business.
- **Adapter**: the class on the outside that connects a port to a technology.
- **The only rule**: the dependencies point inward. The inside never imports the outside.

The number six has no meaning. The drawing is a hexagon only to have room for several sides.

### The inside

```java
public record Order(String id, List<Line> lines, Status status) {
    public long total() { ... }
    public Order pay() {
        if (status == Status.PAID) throw new IllegalStateException("already paid");
        return new Order(id, lines, Status.PAID);
    }
}

public interface Orders   { Optional<Order> find(String id); void save(Order order); }
public interface Payments { boolean charge(String orderId, long cents); }

public class PayOrder {
    private final Orders orders;
    private final Payments payments;
    // constructor

    public boolean pay(String id) {
        var order = orders.find(id).orElseThrow();
        var paid = order.pay();                          // rule: does not pay twice
        if (!payments.charge(id, order.total())) return false;
        orders.save(paid);
        return true;
    }
}
```

There is no annotation. `Payments` says "charge", not "send a POST to the provider". The port is born from what the inside **needs**, not from what the technology offers.

### The tests

The adapters of the test are a map and a lambda:

```java
@Test
void refusedPaymentLeavesTheOrderOpen() {
    var useCase = new PayOrder(orders, (id, cents) -> false);
    assertFalse(useCase.pay("o1"));
    assertEquals(OPEN, orders.find("o1").orElseThrow().status());
}
```

Three tests of this rule ran in 8 ms in total. No mock library was necessary.

### The outside

```java
@RestController
class PaymentController {
    @PostMapping("/orders/{id}/payment")
    ResponseEntity<Void> pay(@PathVariable String id) {
        return payOrder.pay(id) ? ResponseEntity.noContent().build()
                                : ResponseEntity.status(402).build();
    }
}

@Configuration
class Wiring {
    @Bean PayOrder payOrder(Orders orders, Payments payments) { return new PayOrder(orders, payments); }
}
```

The HTTP status, the JSON and the transaction live here. The adapter of the database is tested separately, against a real database.

### Making the rule fail the build

```java
@Test
void theInsideDoesNotKnowTheOutside() {
    noClasses().that().resideInAnyPackage("shop.domain..", "shop.app..")
        .should().dependOnClassesThat()
        .resideInAnyPackage("shop.adapter..", "java.sql..", "javax.sql..", "org.springframework..")
        .check(new ClassFileImporter().importPackages("shop"));
}
```

Placing a `JdbcOrders` field inside `PayOrder` makes the test fail and shows the place:

```
Architecture Violation: Rule 'no classes that reside in any package ['shop.domain..', ...' was violated
Field <shop.app.PayOrder.direct> has type <shop.adapter.JdbcOrders>
```

Without this test, the rule lasts until the first urgent task.

### Where the real difficulty is

**The transaction.** In the example, if `save` fails after `charge`, the customer paid and the order is open. No drawing solves it: an outbox, or an idempotent charge with reconciliation, is needed (see `outbox-pattern`).

**Two models of the same thing.** The JPA entity is an adapter. Keeping it separate from `Order` requires converting. In a system with few rules, using the entity as the domain is an acceptable decision, as long as it is a decision.

### Hexagonal, onion, clean

They are variations of the same rule: dependencies point toward the business. They change the names and the number of rings. Choose one vocabulary and go on.

## Trade-offs

- **For a CRUD it is waste.** If the use case only copies fields from the JSON to the table, three layers of conversion add nothing.
- **An interface for everything is not the goal.** Create a port where there is an external technology. A calculation class does not need one.
- **The database leaks anyway.** Pagination, locks and queries with several tables influence the port. Accept a specific method (`findLatePage`) before inventing a generic one.
- **The in-memory adapter can lie.** It does not have a unique constraint nor a transaction. Run the same tests also against the real adapter.

## Documentation Links

- [Alistair Cockburn: Hexagonal Architecture](https://alistair.cockburn.us/hexagonal-architecture) - doc
- [ArchUnit User Guide](https://www.archunit.org/userguide/html/000_Index.html) - doc
