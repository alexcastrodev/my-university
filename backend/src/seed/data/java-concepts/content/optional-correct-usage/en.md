---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

An `Optional` is a box that has one value, or none. It serves to say, in the type of the method, "**there may be no answer**". Whoever calls is forced to think about it.

It has one trap that everybody falls into:

```java
user.orElse(createGuest());            // creates the guest ALWAYS
user.orElseGet(() -> createGuest());   // creates it only if there is no user
```

I counted the calls, with a user that **existed**:

| | Times that it created the guest |
|---|---|
| `orElse(createGuest())` | **1** |
| `orElseGet(() -> createGuest())` | 0 |

If `createGuest` writes to the database, there will be a new guest at each access. This lesson shows how to use `Optional` well.

## Use Cases

- A search by id or email that may find nothing.
- Getting something inside something inside something, any of which may not exist.
- The largest of a list that may be empty.

## Deep Dive

I ran everything with Java 25.

### Why `orElse` always runs

It is not a defect of `Optional`: Java calculates the arguments **before** calling a method. `orElseGet` receives a function, and only calls it if necessary.

The rule: `orElse` for something ready (`"unknown"`, `0`), `orElseGet` for something that needs to be created or fetched.

### Following a path without `if`

```java
Optional<Customer> found = findByEmail("ana@example.com");

String city = found
        .map(Customer::address)
        .map(Address::city)
        .orElse("unknown");
```

If any step is missing, the rest is skipped, and the answer is `"unknown"`. A `map` that returns `null` also becomes empty.

If the step already returns an `Optional`, use `flatMap`. Otherwise you get a box inside a box.

### Deciding what to do at the end

```java
Customer c = found.orElseThrow(() -> new CustomerNotFound(email));

found.ifPresentOrElse(
        this::sendDiscount,
        () -> log("no customer with this email"));
```

### `isPresent` with `get` gains nothing

```java
if (found.isPresent()) {          // the same as "if (x != null)"
    use(found.get());
}

found.ifPresent(this::use);       // better
```

And `get` alone is dangerous: on an empty one, it throws `NoSuchElementException: No value present`. If you want the exception, `orElseThrow` says so in the name.

### Creating

| | With a value | With `null` |
|---|---|---|
| `Optional.of(x)` | Full | `NullPointerException` |
| `Optional.ofNullable(x)` | Full | Empty |
| `Optional.empty()` | | Empty |

### A list of searches

```java
List<Customer> customers = emails.stream()
        .map(this::findByEmail)
        .flatMap(Optional::stream)
        .toList();
```

The ones that were not found disappear from the list.

## Trade-offs

- **Use it in the return of methods**. Not in fields: it is not `Serializable`, and I got `NotSerializableException` on writing one.
- **Not in parameters**: whoever calls has to wrap the value, and can still pass `null`. Prefer two methods.
- **Never return `null` from a method that returns `Optional`**: whoever calls trusts it, and gets a `NullPointerException`.
- **For lists, return an empty list**: `Optional<List<X>>` has two ways of saying "nothing".
- **`OptionalInt` has no `map`**: it exists to avoid creating objects. `IntStream.empty().max()` returns an empty one, and `sum()` returns 0.

## Lab

In this lab you get `PreferenceResolver`, a class with five lookups of preferences that may or may not have a value. Your job is to implement each one with `Optional`'s combinators, without manual `isPresent()`/`get()` checks. The core idea is to feel what each combinator expresses and when a default value gets computed, which matters a lot when that default is expensive.

**The scenario**

A nickname, a UI theme, the zip code of an address and a list of optional nicknames: all of them may be absent, and the code has to cope without a loose `null`.

- `PreferenceResolver`: the methods `normalize`, `displayName`, `resolveTheme`, `zipOf`, `presentNicknames` and the optional `requireNickname`.
- `Address`: a nested record with the `zip`.
- `PreferenceResolverTest`: checks the present and absent cases of each method, including whether the theme's `Supplier` is called or not.

**What you will do, step by step**

1. **Wrap the possibly null (TODO-00).** In `normalize`, turn a nickname that may be `null` into an `Optional`, treating `null` as absent (`Optional.ofNullable`).
2. **Simple and lazy defaults (TODO-01 and TODO-02).** In `displayName`, return the nickname or the literal `"Guest"`. In `resolveTheme`, return the stored theme or whatever the `Supplier` produces, never calling the `Supplier` when a theme is already stored. That is what separates a combinator that takes a `Supplier` from one that takes an already computed value.
3. **Navigate without `if` (TODO-03).** In `zipOf`, extract the zip code from the address, or `"UNKNOWN"` if the address is absent, chaining the mapping instead of testing `isPresent()`.
4. **Collect only the present ones (TODO-04).** In `presentNicknames`, filter out the empty `Optional`s of a `List<Optional<String>>` and gather the values into a list, keeping the original order.

**How you know you are done**

`mvn test` is all green. You should be able to explain why `orElse(value)` and `orElseGet(supplier)` behave differently when the default is expensive, and why `Optional` suits a return type but not a field or parameter.

**Optional challenges**

- **TODO-05:** implement `requireNickname`, which returns the nickname when present or throws `NoSuchElementException("nickname required")` when absent.

**Prerequisites:** basic Java syntax, lambdas and the idea of a missing value with `null`.

**How to run it:** clone the repository, go into `java-concepts/optional-correct-usage` and run `mvn test` (or, from the root, `mvn -pl java-concepts/optional-correct-usage test`). The methods throw `UnsupportedOperationException` until you implement them, so the red tests show what is left.

## Documentation Links

- [Optional — Java SE 25 API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Optional.html) — doc
