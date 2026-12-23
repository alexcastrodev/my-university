---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Check the data once, at the entrance, and turn it into a type that **can only exist if it is valid**. From then on nobody needs to check again, and the compiler refuses who forgot. Alexis King summarized the idea in 2019: *parse, don't validate*.

## Use Cases

- The same `if (email == null || !email.contains("@"))` appears in five places.
- Two parameters of type `String` were exchanged in a call, and the compiler accepted it.
- An object with five optional fields allows combinations that make no sense.

## Deep Dive

### Validating forgets, parsing remembers

```java
void register(String email) {
    if (!isValid(email)) throw new IllegalArgumentException();   // validates
    save(email);                                                 // and it is still a String
}
```

`save` receives a `String`. It does not know that it was checked, so either it checks again or it trusts. The information was discovered and thrown away.

```java
public record Email(String value) {
    public Email {
        value = value.strip().toLowerCase(Locale.ROOT);
        if (!value.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+"))
            throw new IllegalArgumentException("invalid e-mail: " + value);
    }
}

void save(Email email) { ... }       // impossible to call with an invalid one
```

The compact constructor of the `record` is the only door. As it also normalizes, two ways of writing become the same value:

```java
new Email("  Ana@Example.COM ").equals(new Email("ana@example.com"))   // true
```

### The exchange of parameters disappears

```java
void transfer(String from, String to, long amount)              // transfer(to, from, 10) compiles
void transfer(AccountId from, AccountId to, Money amount)       // Money in the wrong place does not
```

`from` and `to` still have the same type. For those, use names: a `record Transfer(AccountId from, AccountId to, Money amount)`.

### Making the impossible not representable

A contact needs an e-mail, a telephone, or both. With optional fields:

```java
record Contact(Email email, String phone) { }     // and both null?
```

There are four combinations, and one is invalid. With a sealed type, there are only the three:

```java
sealed interface Contact {
    record ByEmail(Email email) implements Contact { }
    record ByPhone(String number) implements Contact { }
    record Both(Email email, String number) implements Contact { }
}

static String send(Contact c) {
    return switch (c) {
        case Contact.ByEmail(var email) -> "mail " + email.value();
        case Contact.ByPhone(var number) -> "sms " + number;
        case Contact.Both(var email, var number) -> "mail " + email.value() + " and sms " + number;
    };
}
```

There is no `default` and no check for null. If someone creates a fourth way, this `switch` stops compiling, which is what we want (see `records-and-sealed-types`).

The same applies to states. An order with `status`, `paidAt` and `cancelReason` allows a paid one without a date. `Open`, `Paid(Instant at)` and `Cancelled(String reason)` do not.

### The list that is never empty

```java
public record NonEmpty<T>(T first, List<T> rest) {
    public static <T> Optional<NonEmpty<T>> of(List<T> list) {
        return list.isEmpty() ? Optional.empty()
            : Optional.of(new NonEmpty<>(list.getFirst(), list.subList(1, list.size())));
    }
}
```

The case of the empty list is decided once, where it is possible to answer something useful to the user. The function that calculates the largest item does not need to return `Optional` nor throw an exception.

### Where to do it

At the borders: the controller, the message consumer, the reading of a file, the configuration. Outside, `String` and JSON. Inside, only types that say something.

```java
record RegisterRequest(@NotBlank String email, @NotBlank String name) { }   // outside

registration.register(new Email(request.email()), new Name(request.name()));   // inside
```

Bean Validation is still useful for returning **all** the errors of a form at once. The constructor stops at the first one, and is the guarantee.

### What it does not cover

"The e-mail exists" and "the e-mail is not in use" are not properties of the text. They depend on the world and change afterward. `Email` guarantees the format, and nothing more. Uniqueness is a matter for the database.

## Trade-offs

- **More types.** Do it for what has a rule or circulates a lot: identifiers, money, e-mail. A `Description` that accepts any text gains nothing.
- **Conversions with frameworks.** JPA needs an `AttributeConverter`, and Jackson, `@JsonValue`. It is done once per type.
- **Old data can break the reading.** If a rule became stricter, the database has values that no longer pass. Treat this in the reading, or correct the data first.
- **Beware of too strict a rule.** An expression that refuses names with an apostrophe or new domains loses customers. When in doubt, check little.
- **Each object costs memory.** It matters in arrays with millions, and rarely in a web application.

## Documentation Links

- [Alexis King, "Parse, don't validate"](https://lexi-lambda.github.io/blog/2019/11/05/parse-don-t-validate/) - doc
- [Java SE 25: Record Classes](https://docs.oracle.com/en/java/javase/25/language/records.html) - doc
- [Java SE 25: Sealed Classes and Interfaces](https://docs.oracle.com/en/java/javase/25/language/sealed-classes-and-interfaces.html) - doc
