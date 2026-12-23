---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Let the client repeat a `POST` without creating two payments. The client sends an `Idempotency-Key`, and the server guarantees that the same key executes **only once**, even with 20 simultaneous requests.

## Use Cases

- Payments, orders, sending messages: anything that cannot happen twice.
- A mobile application that loses the signal after sending and does not know whether it arrived.
- Calls between services with automatic retries.

## Deep Dive

### The problem

The client sends, the server charges, and the answer gets lost on the way back. To the client, it looks like a failure. If it does not repeat, it may lose the order. If it repeats, it may pay twice. Only the server can solve it, and it needs to recognize the repetition.

```http
POST /payments
Idempotency-Key: 11111111-1111-4111-8111-111111111111
```

The key is born in the client, **once per intention**: when the person opens the payment screen, not on each click.

### The version that fails

```java
var old = find(key);
if (old.isPresent()) return old.get();
var response = charge(request);
save(key, response);
return response;
```

It works in the manual test. With 20 simultaneous requests with the same key, it created **20 payments**. All of them looked before any of them saved.

### Reserve the key first

```sql
CREATE TABLE idempotency (
    key          uuid PRIMARY KEY,
    request_hash text NOT NULL,
    status       int,
    response     text,
    created_at   timestamptz NOT NULL DEFAULT now()
);
```

```java
@Transactional
public ResponseEntity<String> pay(UUID key, String body) {
    var hash = sha256(body);
    int inserted = db.sql("""
            INSERT INTO idempotency (key, request_hash) VALUES (?, ?)
            ON CONFLICT DO NOTHING""").params(key, hash).update();

    if (inserted == 0) {
        var saved = db.sql("SELECT request_hash, status, response FROM idempotency WHERE key = ?")
                .param(key).query(Saved.class).single();
        if (!saved.requestHash().equals(hash))
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT, "key used with another request");
        return ResponseEntity.status(saved.status())
                .header("Idempotent-Replayed", "true").body(saved.response());
    }

    var response = charge(body);
    db.sql("UPDATE idempotency SET status = 201, response = ? WHERE key = ?")
            .params(response, key).update();
    return ResponseEntity.status(201).body(response);
}
```

| | Naive | Reserving |
|---|---|---|
| Payments created with 20 requests | 20 | **1** |
| Different answers | 20 | 1 |

The primary key does the work. The second `INSERT` **waits** for the first transaction to finish. If it confirms, the second one reads the ready answer. If it fails, the reservation disappears together, and the second one executes.

### The cases to decide

| Situation | Answer |
|---|---|
| repeated key, same body | the saved answer, with the same status |
| repeated key, **another body** | `422`: it is a bug in the client |
| without the header | `400`, if the operation requires it |
| failed before (500) | executes again |

The last one was tested: the first attempt gave an error, the reservation was undone, and the repetition with the same key created the payment.

The IETF has a draft for the `Idempotency-Key` header, still not a standard. Stripe popularized the format.

### When the charge is outside

The transaction of the database does not undo a charge at a provider. If the application falls between charging and confirming, the reservation disappears, and the repetition charges again. Therefore:

1. **Pass on the key** to the provider, which should also accept one.
2. Save the state `PROCESSING` in a **separate** transaction, before calling.
3. If someone finds `PROCESSING`, answer `409`, and a task checks with the provider what happened.

It also avoids another problem: with the call inside the transaction, each repetition that waits holds a connection from the pool.

### Details that matter

- **The key belongs to a user.** Use `(user_id, key)` as the primary key, so that nobody reads the answer of another person.
- **Delete the old ones.** 24 hours is common. Document it.
- **Do not save validation errors.** The client will correct and send again.
- **Message consumers** have the same problem, with the id of the message (see `transactional-outbox-inbox-and-idempotent-consumers` in .NET, the idea is the same).

## Trade-offs

- **Sometimes a natural key is enough.** `UNIQUE (cart_id)` in the orders solves it without a new table or header.
- **`PUT` with an id chosen by the client is already idempotent.** If you can design the API like this, it is simpler.
- **It costs one write per request** and the space of the saved answers. Apply it where repetition hurts, not in the whole API.
- **Redis is faster, but does not take part in the transaction.** If the key is saved and the payment is not, or the opposite, the guarantee is lost.

## Documentation Links

- [IETF draft: The Idempotency-Key HTTP Header Field](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/) - doc
- [Stripe API: Idempotent requests](https://docs.stripe.com/api/idempotent_requests) - doc
