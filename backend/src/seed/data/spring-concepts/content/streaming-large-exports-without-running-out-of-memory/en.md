---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

The "export to CSV" button works in the test, with 200 rows. In production, a customer has 2 million, and the application goes down for everybody.

The idea of the solution is simple: read a piece from the database, write that piece to the response, forget it, repeat. The memory used does not depend on the size of the file. In practice there are four ways of getting it almost right, and all four load everything.

This concept measures each one with a 256 MB heap, and shows a problem that is worse than running out of memory: the file that arrives **incomplete, with no error at all**.

## Use Cases

- **Exporting reports** in CSV or JSON.
- **Integrations** where another system downloads everything at night.
- **Any response** whose size grows with the customer's data.

## Deep Dive

### Five attempts

2 million rows, 70 MB of CSV, PostgreSQL 18, `-Xmx256m`:

| Attempt | Result |
|---|---|
| return a `List` | `OutOfMemoryError` |
| `StreamingResponseBody` | `OutOfMemoryError` |
| the same, with `fetchSize` of 1000 | `OutOfMemoryError` |
| the same, with `@Transactional` on the method | `OutOfMemoryError` |
| `fetchSize` **and** a transaction inside the body | **70 MB in 0.6 s, with a heap peak of 44 MB** |

Each failure has a different reason:

- **`StreamingResponseBody` only solves the output.** The reading continues as before, and the PostgreSQL driver, by default, brings the **entire** result to memory before delivering the first row.
- **`fetchSize` is ignored outside a transaction.** To read in pieces, the driver opens a cursor, and a cursor only lives inside a transaction. With autocommit on, it goes back to bringing everything, without warning.
- **`@Transactional` closes too early.** The method only **returns** the function that will write. The transaction ends there, and the body runs afterwards, on another thread. I checked inside it: active transaction, `false`.

### The one that works

```java
@GetMapping("/events.csv")
ResponseEntity<StreamingResponseBody> export() {
    return ResponseEntity.ok()
            .contentType(new MediaType("text", "csv"))
            .header("Content-Disposition", "attachment; filename=\"events.csv\"")
            .body(out -> readOnlyTx.executeWithoutResult(status -> write(out)));
}

void write(OutputStream out) {   // jdbc.setFetchSize(1000)
    var w = new BufferedWriter(new OutputStreamWriter(out, StandardCharsets.UTF_8));
    try {
        jdbc.query("select id, name, amount from event order by id", (ResultSet rs) -> {
            try {
                w.write(rs.getLong(1) + "," + rs.getString(2) + "," + rs.getInt(3) + "\n");
            } catch (IOException e) { throw new UncheckedIOException(e); }
        });
        w.flush();
    } catch (IOException e) { throw new UncheckedIOException(e); }
}
```

`readOnlyTx` is a `TransactionTemplate` with `setReadOnly(true)`, and `jdbc` is a `JdbcTemplate` of its own for this, with the `fetchSize`. The first byte arrived in 10 ms, and not at the end: the person sees the download start.

With JPA, there is one more trap: each entity read stays in the persistence context. For exports, read columns, and not entities.

### Letting the database write the CSV

PostgreSQL generates CSV on its own, with the quotes and escapes right:

```java
@GetMapping("/events.csv")
StreamingResponseBody export() {
    return out -> {
        try (var c = dataSource.getConnection()) {
            c.unwrap(PGConnection.class).getCopyAPI().copyOut(
                "copy (select id, name, amount from event order by id) to stdout with (format csv, header)", out);
        } catch (SQLException e) { throw new IOException(e); }
    };
}
```

It gave the same 70 MB, in the same 0.6 s and with a peak of 43 MB. There is no `fetchSize` or transaction to forget. It is the best option when the CSV is a direct copy of a query. In the version with Java, use a CSV library: a name with a comma breaks my example.

### The file that arrives cut

What happens if something goes wrong in the middle? The status `200` has already been sent, and there is no way back.

| Problem in the middle | What the client sees |
|---|---|
| exception while writing | connection closed: `curl` ends with error 18 |
| **asynchronous request time limit** | **status 200, `curl` ends with 0, and the file cut in the middle of a line** |

The second one is the dangerous one. Tomcat gives an asynchronous request 30 seconds by default. When the time is up, the response is **ended normally**, and everybody believes that the file is complete. I lowered the limit to reproduce it: 57 of the 70 MB arrived, and nobody complained.

Two defenses, and use both:

```properties
spring.mvc.async.request-timeout=30m
```

And say in the file itself that it ended: a last line with the total number of rows, or the count in a separate request. The one who imports it checks.

### The connection stays busy

During the entire download, one connection of the pool is in use. A client with a slow network takes 20 minutes, and 10 of them stop the application. Limit how many exports run at the same time, and use a separate small pool. See `connection-pool-sizing-with-hikaricp`.

For large files, there is a better design: generate the file in the background, keep it in object storage, and give a link. The download no longer depends on the database, and can be resumed. See `long-running-operations-with-202-and-status`.

## Trade-offs

- **For a few thousand rows, return the list.** It is simpler, and an error becomes a proper status 500. Put a limit in the query, and keep it that way.
- **A long transaction holds back the cleaning of the database.** While it is open, `VACUUM` does not remove old versions of rows. Minutes are fine, hours are not.
- **Each database has its own way.** What is here is about PostgreSQL. In MySQL, the driver asks for another setting. Always test with a small heap.
- **A CSV opened in Excel can run formulas.** A name that starts with `=`, `+`, `-` or `@` becomes a formula. If the data comes from users, put an apostrophe in front.
- **Test with the volume.** None of the four errors appears with 200 rows. A test with a large table and `-Xmx256m` finds them all.

## Documentation Links

- [Spring Framework: Asynchronous Requests](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-async.html) - doc
- [PostgreSQL JDBC: Getting results based on a cursor](https://jdbc.postgresql.org/documentation/query/) - doc
