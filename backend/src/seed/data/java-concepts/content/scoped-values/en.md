---
version: 1.1
updatedAt: 2026-12-23
---
## Objective

For twenty years the only way to hand a value to code deep in a call stack without threading it through every method signature was `ThreadLocal` — a per-thread mutable slot that any code holding the key can overwrite with `set()`, and that leaks unless every path that writes it also calls `remove()` in a `finally`. `ScopedValue` (`java.lang.ScopedValue`), finalized in Java 25 by JEP 506, replaces that slot with an immutable binding whose lifetime is the *dynamic extent* of a lambda: `ScopedValue.where(KEY, value).run(() -> ...)` makes `KEY.get()` return `value` for every frame called from that lambda — including threads forked inside it — and unbinds it the instant `run()` returns. There is no `set()`, so nothing downstream can mutate the context out from under its caller, and there is no `remove()` to forget, so there is nothing to leak. This is a stable, production-ready API, not a preview one.

## Use Cases

- Carrying request-scoped context — request ID, authenticated user, tenant, trace/span identifiers, locale — from an inbound handler down to a repository or logger many frames away, without adding a `RequestContext ctx` parameter to every method in between.
- Running that same pattern on a server that reuses pooled platform threads, where a `ThreadLocal` left behind by one request is visible to the *next* request served by the same thread — a correctness bug on top of the memory leak.
- Running it on virtual threads at the scale they are built for: a million in-flight requests means a million threads, and a per-thread `ThreadLocal` copy per thread is a million copies of that context; a `ScopedValue` binding is designed for exactly this fan-out.
- Propagating context into forked subtasks of a `StructuredTaskScope` with zero plumbing — the child sees the parent's binding automatically, no `InheritableThreadLocal` and no manual copy at the fork site.
- Enforcing that a piece of context is *only* readable where it makes sense: outside the binding, `get()` throws rather than quietly returning a stale value from a previous request.

## Deep Dive

### Declaring a scoped value: it is a key, not a container

```java
public class Server {
    // static final — one shared key for the whole program
    static final ScopedValue<String> CURRENT_USER = ScopedValue.newInstance();
    static final ScopedValue<String> REQUEST_ID   = ScopedValue.newInstance();
}
```

`newInstance()` does not create a slot holding anything. The `ScopedValue` object is a *key* — the value it maps to depends entirely on which binding is active on the current thread at the moment `get()` runs. That is why the idiomatic declaration is `static final` and package/class-level: the same key object has to be visible to the code that binds it and to the code far below that reads it. Making it an instance field, or creating a new one per request, defeats the whole mechanism — the reader would need a reference to *that* instance, which is the parameter-threading problem the class exists to solve.

### Binding with `run()` and `call()`

```java
// run() — no result
ScopedValue.where(CURRENT_USER, "alice").run(() -> {
    System.out.println(CURRENT_USER.get());   // "alice"
    processRequest();                          // any depth below also sees "alice"
});

System.out.println(CURRENT_USER.isBound());    // false — binding is gone
```

`where(key, value)` returns a `ScopedValue.Carrier`: an immutable description of "this key bound to this value", which has not taken effect yet. Nothing is bound until you invoke an operation on the carrier. `run(Runnable)` executes the lambda with the binding in place and returns `void`; `call(...)` does the same but returns the lambda's result and may propagate checked exceptions:

```java
String greeting = ScopedValue.where(CURRENT_USER, "bob").call(() -> {
    return "Hello, " + CURRENT_USER.get();     // "Hello, bob"
});
```

The binding's lifetime is exactly the execution of that lambda — its *dynamic extent*, meaning every method it calls, and every method those call, on this thread. When the lambda returns (normally or by throwing), the binding is torn down by the runtime. There is no code path that can skip that teardown.

### Nested rebinding shadows, it does not mutate

There is no `CURRENT_USER.set(...)`. The only way to change what a key resolves to is to open a *new* scope that binds it again; that inner binding shadows the outer one for its own extent, and the outer value comes back automatically:

```java
ScopedValue.where(CURRENT_USER, "alice").run(() -> {
    System.out.println(CURRENT_USER.get());       // before: "alice"

    ScopedValue.where(CURRENT_USER, "admin").run(() -> {
        System.out.println(CURRENT_USER.get());   // during: "admin"
        escalatedOperation();                      // sees "admin"
    });

    System.out.println(CURRENT_USER.get());       // after:  "alice" — restored
});
```

This is the structural difference from `ThreadLocal`. A rebinding is visible only *downward*, into the nested lambda; it can never be visible *upward* to the code that opened the outer scope. A callee cannot corrupt its caller's view of the context, because rebinding is scoped by the language construct rather than by discipline.

### Safe access: `isBound()`, `orElse()`, `orElseThrow()`

Calling `get()` with no binding active is a hard failure:

```java
static final ScopedValue<String> TENANT = ScopedValue.newInstance();

TENANT.get();   // NoSuchElementException — nothing is bound on this thread
```

For code that can legitimately run both inside and outside a binding (a logger, a metrics interceptor, a utility called from both a request path and a startup path), use one of the safe accessors instead:

```java
if (TENANT.isBound()) {
    log("tenant=" + TENANT.get());
}

String tenant  = TENANT.orElse("default");
String tenant2 = TENANT.orElseThrow(() -> new IllegalStateException("no tenant bound"));
```

`orElse` supplies a fallback; `orElseThrow` swaps the generic `NoSuchElementException` for a domain-specific one at the boundary where the failure is actually meaningful. Note the contrast with `ThreadLocal.get()`, which returns `null` (or the `initialValue()`) when unset — a missing binding there is silently indistinguishable from a binding whose value happens to be `null`.

### Binding several keys in one carrier

`Carrier.where(...)` returns a new carrier with the extra binding added, so bindings chain:

```java
static final ScopedValue<String> USER   = ScopedValue.newInstance();
static final ScopedValue<String> LOCALE = ScopedValue.newInstance();

ScopedValue.where(USER, "alice")
           .where(LOCALE, "pt-PT")
           .run(() -> {
               System.out.println(USER.get());     // "alice"
               System.out.println(LOCALE.get());   // "pt-PT"
           });
```

Both bindings share one scope: they take effect together when `run()` starts and are torn down together when it returns. This is the normal way to establish a whole request context in one place, instead of nesting a `run()` per key.

### Inheritance: only by the subtasks of a `StructuredTaskScope`

A thread created inside the extent does **not** inherit the binding. The exception is the subtasks of a `StructuredTaskScope`, which see it with no copy of the value per thread:

```java
static final ScopedValue<String> REQUEST_ID = ScopedValue.newInstance();

ScopedValue.where(REQUEST_ID, "req-42").call(() -> {   // call(), because join() throws InterruptedException
    try (var scope = StructuredTaskScope.open()) {
        var user  = scope.fork(() -> fetchUser(REQUEST_ID.get()));    // sees "req-42"
        var order = scope.fork(() -> fetchOrder(REQUEST_ID.get()));   // sees "req-42"
        scope.join();
        return render(user.get(), order.get());
    }
});
```

I read the value from each kind of thread, all started inside the extent, on Java 25:

| Who reads | Result |
|---|---|
| subtask of `StructuredTaskScope` | `req-42` |
| `Thread.ofPlatform().start(...)` | `NoSuchElementException` |
| `Thread.ofVirtual().start(...)` | `NoSuchElementException` |
| `newVirtualThreadPerTaskExecutor()` | `NoSuchElementException` |
| `CompletableFuture.supplyAsync(...)` | `NoSuchElementException` |
| `parallelStream()` | **`req-42` in some elements, error in others** |

It is on purpose. `StructuredTaskScope` guarantees that the subtasks finish before the `try` block ends, so the value is always valid while they run. An ordinary thread gives no such guarantee.

The last line is the trap: in a `parallelStream()`, part of the work runs on the thread that called it, and that part works. In the other cases, read the value before and bind it again inside the task:

```java
String id = REQUEST_ID.get();
executor.submit(() -> ScopedValue.where(REQUEST_ID, id).call(() -> fetchUser(REQUEST_ID.get())));
```

The `structured-concurrency` concept covers the scope side. `StructuredTaskScope` is still in preview in Java 25, while `ScopedValue` is final.

### How this relates to the memory model

The companion `visibility-and-safe-publication` concept covers what it takes to share mutable state across threads correctly — a happens-before edge via `volatile`, a lock, or a `final` field. `ScopedValue` does not solve that problem; it avoids it. A binding is established before the child task starts and is never written again, so there is no concurrent write for a reader to miss and no reordering to reason about. Two subtasks reading `REQUEST_ID.get()` cannot observe different values, cannot observe a torn value, and need no synchronization — because there is no second write anywhere in the picture. Sharing a *mutable* object through a scoped value puts you right back in the memory model's territory, though: the binding is immutable, the object it points at is whatever you made it.

## Trade-offs

- **The value is readable only inside the dynamic extent that bound it.** You cannot bind once at startup and read anywhere later, the way some `ThreadLocal`-based frameworks are configured; every read has to sit under a `run()`/`call()` on the same thread, and code that ends up outside one fails loudly rather than degrading.

  ```java
  ScopedValue.where(CURRENT_USER, "alice").run(() -> doWork());
  CURRENT_USER.get();   // NoSuchElementException — extent already ended
  ```

- **"Key, not a container" is the mental model shift people trip over.** Developers coming from `ThreadLocal` expect the object itself to hold something and look for a setter; there isn't one, and code written on the wrong assumption tends to create a fresh `ScopedValue` per request, which nothing downstream can read.

- **Immutable and auto-cleaned vs. mutable and manually cleaned.** The `ThreadLocal` idiom pushes the correctness burden onto every call site; the scoped value form makes both properties structural.

  ```java
  // ThreadLocal — any code can set(), and forgetting remove() leaks on a pooled thread
  static final ThreadLocal<String> TL = new ThreadLocal<>();
  TL.set("alice");
  try {
      handle();          // callees may call TL.set(...) and change it for the caller
  } finally {
      TL.remove();       // must not forget this
  }

  // ScopedValue — no set() exists, teardown is not optional
  static final ScopedValue<String> SV = ScopedValue.newInstance();
  ScopedValue.where(SV, "alice").run(() -> handle());
  ```

- **Rebinding costs a scope, not an assignment.** Where `ThreadLocal` lets you swap a value with one statement, changing a scoped value means opening a nested `run()`/`call()` and moving the affected code into it — cleaner to reason about, but a real restructuring cost when it hits code that mutates context in several places.

- **Retrofitting an existing `ThreadLocal`-based stack is not a mechanical rename.** The bind site has to be hoisted to a point that encloses every read — typically a servlet filter or handler wrapper — and any library on the path that reads the old `ThreadLocal` keeps needing it, so mixed setups are common during migration.

- **It does not reach executors, and neither the ones you created.** A task in an executor, in a `CompletableFuture` or in an ordinary thread does not see the binding. The value has to be read before and bound again inside the task.

## Lab

In this lab you get `RequestContext`, a class that carries the current user (and a locale) through a call chain without threading a parameter through every method, using `ScopedValue` instead of `ThreadLocal`. Your job is to fill in the reads and the bindings. The core idea is to feel that a `ScopedValue` has no `set()`: you only read it, or bind a value for the duration of a piece of code.

**The scenario**

Each request has its own user, and code deep in the stack needs to see it without anyone passing it along.

- `RequestContext`: two private `ScopedValue<String>`s (`CURRENT_USER` and `CURRENT_LOCALE`) behind static methods. `currentLocale()` is already written and returns `"en-US"` when nothing is bound.
- `RequestContextTest`: besides the basic cases, it has tests for nesting, for two concurrent threads and for a child thread created by hand.

**What you will do, step by step**

1. **Read the bound value (TODO-00 to TODO-02).** `currentUser()` uses `get()` and lets the `NoSuchElementException` bubble up unhandled when nothing is bound. `hasCurrentUser()` uses `isBound()`. `currentUserOrDefault(fallback)` uses `orElse(...)`.
2. **Bind during an action (TODO-03 and TODO-04).** For the version that returns a result, use `ScopedValue.where(CURRENT_USER, user).call(...)` and return whatever the action returns. For the `Runnable` version, use `where(...).run(...)`. The binding must not be visible before the call nor after it returns.

Once everything is green, reread two tests carefully. `nestedRunAsShadowsThenRestores` shows that a new binding only shadows the previous one within its extent and does not leak upward. `plainChildThreadDoesNotInheritBinding` shows that a thread you start yourself is outside the extent: only a `StructuredTaskScope` subtask sees the parent's binding automatically.

**How you know you are done**

`mvn test` is all green. You should be able to explain why `ScopedValue` is immutable and limited to an extent, and why that avoids the leaks and implicit inheritance that `ThreadLocal` has.

**Optional challenges**

- **TODO-05:** implement `runAs(user, locale, action)` binding `CURRENT_USER` and `CURRENT_LOCALE` together, by chaining a second `.where(...)` onto the `Carrier` returned by the first and then calling `.run(action)`.

**Prerequisites:** `ThreadLocal`, lambdas and `Runnable`, and JDK 25.

**How to run it:** clone the repository, go into `java-concepts/scoped-values` and run `mvn test` (or, from the root, `mvn -pl java-concepts/scoped-values test`). The methods throw `UnsupportedOperationException` until you implement them, so the red tests show what is left.

## Documentation Links

- [JEP 506 — Scoped Values](https://openjdk.org/jeps/506) — doc
- [ScopedValue — Java SE 25 API docs](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/lang/ScopedValue.html) — doc
