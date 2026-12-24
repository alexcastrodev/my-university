---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Tests that share a database can disturb each other: one leaves a row, and another fails. This lesson shows the simplest way to clean the data, why to do it **before** and not after, and what is worth testing with a database.

## Use Cases

- Correct tests that fail only when they run together.
- Clean the database quickly between tests.
- Decide which queries deserve a test.

## Deep Dive

I ran everything with PostgreSQL 17.

### Clean at the beginning

```java
@BeforeEach
void clean() {
  jdbc.execute("truncate customers, address restart identity cascade");
}
```

Why not in `@AfterEach`? If you stop the test in the debugger, or if the process dies, the cleaning does not run, and the **next** execution fails. At the beginning, it always runs. And, when a test fails, the data is still there for you to look at.

### `truncate`, not `deleteAll`

I cleaned 500 customers in the two ways:

| Way | Time |
|---|---|
| `customers.deleteAll()` | 156 to 256 ms |
| `truncate` | about 1 ms |

`deleteAll` loads all the objects and deletes one by one. `truncate` also restarts the ids, and `cascade` cleans the tables that depend on this one.

### Undoing does not return the ids

I inserted 3 rows, undid the transaction and inserted another one. Its id was **4**. In PostgreSQL, a sequence does not go back.

So, never write a fixed id in a test:

```java
assertEquals(1L, saved.getId());                  // depends on the order of the tests
assertEquals(saved, customers.findByEmail(...));  // correct
```

### Each test creates what it uses

A big file with data for all the tests looks practical. After some time, nobody knows who depends on which row, and nobody can change it.

Use small functions with standard values: `aCustomer().withCredit("50.00")`. The test shows only what matters to it (see `reusing-test-fixtures-and-parameterized-tests`).

### What to test with a database

| Case | Test? |
|---|---|
| a query with conditions, join or grouping | yes |
| saving that involves several tables | yes, including the error in the middle |
| a unique rule or a rule of the table | yes, once |
| `findById`, a simple `save` | no: the complete tests already use them |

Writing deserves more attention than reading: a wrong reading is corrected in the next version, and wrong data remains.

## Trade-offs

- **Two tests in the same database at the same time disturb each other.** Run them in sequence. If you need more speed, use one database per process.
- **Never point this cleaning at a real database.** With `@ServiceConnection`, the address is always that of the container.
- **A new container per class is safer and much slower.** One shared container with `truncate` is enough.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020) — Chapter 10 "Testing the database", Sections 10.3-10.5, pp. 243-254 — book
- [Testcontainers for Java](https://java.testcontainers.org/) — doc
- [JUnit 5 User Guide — Parallel Execution](https://junit.org/junit5/docs/current/user-guide/#writing-tests-parallel-execution) — doc
