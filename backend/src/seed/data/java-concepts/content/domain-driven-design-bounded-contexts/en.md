---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Understand the part of Domain-Driven Design that decides the architecture: the same word means different things in different parts of a company, and each part deserves its own model. The limit within which a word has a single meaning is a **bounded context**.

## Use Cases

- The class `Customer` has 60 fields, and each team uses 8 of them.
- Deciding where to separate modules or services.
- Integrating with a legacy system or an external API without letting its model invade yours.

## Deep Dive

### One word, three meanings

| Area | What a "product" is |
|---|---|
| Catalog | name, photos, description, category |
| Inventory | code, location, quantity, weight |
| Billing | tax code, price, tax rate |

The common attempt is a `Product` with everything. Each area adds its fields, half of them are null depending on who loaded it, and changing the weight requires talking to billing.

The proposal of Eric Evans is to accept the difference:

```java
package shop.catalog;    record Product(Sku sku, String name, List<Photo> photos) { }
package shop.inventory;  record StockItem(Sku sku, Location location, int quantity, Grams weight) { }
package shop.billing;    record TaxableItem(Sku sku, TaxCode code, Money price) { }
```

They share only the identity (`Sku`). It looks like duplication, but it is not: they are different concepts that had the same name.

### Ubiquitous language

Inside a context, the code uses the words of the people who know the subject. If billing says "write off an invoice", the method is `writeOff()`, not `setStatus(7)`.

The practical test: read a method aloud to someone from the business. If you need to translate, there is a wrong name, and a place where a bug can enter.

### How to find the limits

- **The same word with different meanings**: there is a border.
- **Different words for the same thing**: maybe it is one context divided in two.
- **Who asks for the changes?** Each source of requests tends to be a context.
- **What needs to be consistent immediately?** What changes in the same transaction stays together.

Start with modules in the same application. Moving a border between packages is a refactoring. Between services, it is a project (see `spring-modulith-application-modules-and-verification`).

### How contexts talk

| Relationship | What happens |
|---|---|
| **Customer and supplier** | the one that supplies plans the changes with the one that uses |
| **Conformist** | you accept the other's model as it is |
| **Anti-corruption layer** | you translate at the entrance |
| **Published language** | a stable, documented format: events, a public API |
| **Shared kernel** | a small piece of code belongs to both, and only changes with agreement |

The most useful of them day to day is the anti-corruption layer. The provider sends this:

```json
{ "cust_no": "00042", "st": "A", "bal": "1050", "cur": "986" }
```

And a single class knows it:

```java
class LegacyCustomers implements Customers {
    public Customer find(CustomerId id) {
        var r = client.get("%05d".formatted(id.value()));
        return new Customer(id, r.st().equals("A") ? ACTIVE : BLOCKED,
                            Money.ofCents(Long.parseLong(r.bal()), currency(r.cur())));
    }
}
```

`"st": "A"` does not go beyond this class. When the provider changes, only one file changes.

### Strategic and tactical

The book has two halves. The **strategic** one, of this lesson, decides the borders. The **tactical** one gives building blocks: entity, value object, aggregate, repository, domain event.

Many teams adopt only the second one and end up with an `AbstractAggregateRoot` in a system without a single business rule. If you are going to use only one half, use the first.

Two of the blocks are worthwhile almost everywhere:

- **Value object**: `Money`, `Email`, `Sku`. In Java, a `record` with validation (see `parse-dont-validate`).
- **Aggregate**: the group of objects that changes in a single transaction, always through a single entrance. The order and its items, yes. The order and the customer, no: keep only the `customerId`.

### Where to invest

Evans separates the areas by value:

- **Core**: what differentiates the company. The best people and the richest model go here.
- **Supporting**: necessary, but not a differentiator. Do it simply.
- **Generic**: everybody has it. Buy it: authentication, payment, e-mail.

Applying the entire method to a user registration form is the most common mistake.

## Trade-offs

- **Duplication and conversion.** Three classes instead of one. It pays off when the areas change at a different pace.
- **Data distributed among contexts takes time to agree.** The name changed in the catalog arrives later at billing. The business needs to accept this (see `event-sourcing-and-cqrs`).
- **It requires access to the people who know.** Without conversation with the business, you only have a new folder structure.
- **The limits change.** The first division will be wrong in some point. Therefore, begin with borders that are cheap to move.

## Documentation Links

- [Eric Evans: Domain-Driven Design Reference](https://www.domainlanguage.com/ddd/reference/) - doc
- [Martin Fowler: Bounded Context](https://martinfowler.com/bliki/BoundedContext.html) - doc
- [Martin Fowler: Domain Driven Design](https://martinfowler.com/bliki/DomainDrivenDesign.html) - doc
