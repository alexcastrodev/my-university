---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Your application talks to a database, to an e-mail server, to other companies. In a test, which of them should be real? The answer is in one question: **does someone outside your application see this communication?** This lesson shows how to answer it, with an error that only the real database revealed.

## Use Cases

- Decide if a test uses PostgreSQL or a mocked repository.
- Test the sending of a message to a queue.
- Deal with a database that another team also reads.

## Deep Dive

### Two groups

| | Only yours | Seen by others |
|---|---|---|
| Name in the book of Khorikov | managed | unmanaged |
| Examples | the database of the application, its cache | e-mail, payment, queue read by another team |
| What matters | the final data | the message that left |
| In the test | **real**, in a container | **substitute**, and check what was sent |

You can change the tables and the queries of your database, and nobody notices. A test should not break because of this: verify what is saved.

A message to another company is a promise. Changing a field breaks their system. This is what the test must protect.

### What a mocked repository does not see

```java
class SignUp {
  private final Users users;

  SignUp(Users users) {
    this.users = users;
  }

  void run(String email) {
    if (users.exists(email)) {
      throw new IllegalStateException("already registered");
    }
    users.save(email.toLowerCase());
  }
}
```

There is an error: it searches with the original text and saves in lowercase. I registered `Ana@x.com` and then `ANA@x.com`:

| Test | Result |
|---|---|
| with `mock(Users.class)` | **passes** |
| with a real database | fails: `DuplicateKeyException` |

The mock answers `false` to `exists`, whatever the text. The unique key, the transaction, the type of the column and the SQL only exist in the real database.

### For a real database, use Testcontainers

```java
@Container
@ServiceConnection
static PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:17");
```

Use the same version as in production. H2 is another database, with other rules.

### For external systems

- **HTTP:** a false server, such as WireMock (see `testing-http-clients-with-wiremock`). It verifies the real JSON.
- **Queue:** Kafka or RabbitMQ in a container serves to test the connection. The content of the message is what you compare, field by field.
- **E-mail:** an interface of yours with a mock, or a false SMTP server.

### When a database is both

If another system reads the table `orders`, this table is a public contract, like an API. Test its columns and formats as you would test a message. The other tables continue to be only yours.

A better solution, when possible, is to give a view or an API to the other team, and be free to change the tables.

## Trade-offs

- **Tests with a container are slower to start.** Share one container among the classes, and leave the rules for tests without a database.
- **If you cannot use the real database, do not pretend with mocks.** They would only repeat what the code does. Test the rules, and the queries by hand.
- **A substitute can become old.** Once in a while, run some tests against the test environment of the other company.

## Documentation Links

- Vladimir Khorikov, *Unit Testing Principles, Practices, and Patterns* (Manning, 2020) — Chapter 8 "Why Integration Testing?", "Which Out-of-Process Dependencies to Test Directly", pp. 190-193 — book
