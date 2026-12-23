---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

In REST, the server decides what each endpoint returns. In GraphQL, there is one endpoint and a schema, and **the client chooses the fields**. A screen that needs the book, the author and the last review makes one request, and receives only that.

The freedom has a price for the server: the number of calls and the size of the response are now decided by those who write the query. Hartig and Pérez showed, in 2018, that a query can be evaluated efficiently, but that the size of the response can be prohibitively large, and that it can be calculated before running.

This concept uses Spring for GraphQL and measures the two problems that appear first: N+1 and the nested query. The outputs come from Spring Boot 4.2.1.

## Use Cases

- **Several clients with different needs**: web, mobile and partners over the same data.
- **Screens that gather data from many sources** in one request.
- **An API that evolves without versions**, by adding fields and marking the old ones as `@deprecated`.

## Deep Dive

### Schema first

```graphql
# src/main/resources/graphql/schema.graphqls
type Query {
  books: [Book!]!
}
type Book {
  id: ID!
  title: String!
  author: Author!
}
type Author {
  id: ID!
  name: String!
  books: [Book!]!
}
```

```java
@Controller
class BookController {

    @QueryMapping
    List<Book> books() {
        return repository.findAll();
    }

    @SchemaMapping
    Author author(Book book) {
        return authors.findById(book.authorId());
    }
}
```

`@QueryMapping` answers a field of `Query`. `@SchemaMapping` answers a field of another type, and only runs if the client asks for it.

When the application starts, Spring compares the schema with the code. A field without anyone to answer it appears in the log:

```
GraphQL schema inspection:
    Unmapped fields: {Book=[missing], Query=[secret]}
```

It is a log line at INFO level, and the application starts anyway. Put a test that fails when that list is not empty.

### N+1, the natural mistake

`{ books { title author { name } } }`, with 50 books and 10 authors:

| Method for `author` | Calls |
|---|---|
| `@SchemaMapping`, one book at a time | **50** |
| `@BatchMapping`, all the books together | **1** |

```java
@BatchMapping
Map<Book, Author> author(List<Book> books) {
    var ids = books.stream().map(Book::authorId).collect(toSet());
    var byId = authors.findAllById(ids).stream().collect(toMap(Author::id, identity()));
    return books.stream().collect(toMap(identity(), b -> byId.get(b.authorId())));
}
```

The response is the same. Use `@BatchMapping` in every field that goes to a database or to another service.

### The query that grows by itself

The schema has a cycle: book, author, books of the author. Nothing prevents the client from going around it several times:

```graphql
{ books { author { books { author { books { title } } } } } }
```

| Turns | Response | Calls to `Author.books` |
|---|---|---|
| 1 | 5 KB | 50 |
| 2 | 27 KB | 300 |
| 3 | 134 KB | 1,550 |
| 4 | 673 KB | 7,800 |
| 5 | **3.4 MB** | **39,050** |

Each turn multiplies by five, with 50 books in the database, and the text of the query has fewer than 100 characters. One bean limits it:

```java
@Bean
MaxQueryDepthInstrumentation maxDepth() {
    return new MaxQueryDepthInstrumentation(6);
}
```

```json
{"errors":[{"message":"maximum query depth exceeded 7 > 6", ...}]}
```

The query is refused before running. Combine it with the limits that depth does not cover: `MaxQueryComplexityInstrumentation`, pagination in every list and a timeout. If the API only serves your own applications, accept only previously registered queries.

### Errors come with status 200

An exception in the code gives:

```
HTTP 200
{"errors":[{"message":"INTERNAL_ERROR for f7e1d90f-...", "path":["boom"],
  "extensions":{"classification":"INTERNAL_ERROR"}}], "data":{"boom":null}}
```

- The message of the exception **does not leak**. The identifier leads to the log. For the errors the client needs to understand, use `@GraphQlExceptionHandler`.
- The status is `200`, because part of the response may be good. **Monitoring that only looks at 5xx sees nothing.** Measure the errors by the GraphQL metrics.

### Security

- There is one URL, so a rule by path does not protect a field. Put `@PreAuthorize` in the methods that answer them, or in the service.
- The author of a book can be reached by many paths. Authorizing only in `Query.author` leaves the others open.
- Introspection comes **on** by default. In a private API, turn it off with `spring.graphql.schema.introspection.enabled=false`. That hides the schema, and does not protect it: the limits above are still necessary.

## Trade-offs

- **HTTP cache stops working by default.** Everything is a `POST` to the same URL. The cache moves to the client or to the objects in the server.
- **REST is still simpler** for a public API, files, or a CRUD with one client. Do not adopt GraphQL because of an endpoint that returns too many fields.
- **The schema is a contract.** Removing a field breaks clients that you do not know. Mark it as `@deprecated` and measure the use before removing.
- **The performance is in the hands of those who ask.** A new query from the mobile team can be the slowest in the system, without any deploy on the server. Log the name of the operations.

## Documentation Links

- [Semantics and Complexity of GraphQL (Hartig and Pérez, WWW 2018)](https://doi.org/10.1145/3178876.3186014) - paper
- [An Empirical Study of GraphQL Schemas (Wittern, Cha, Davis, Baudart and Mandel, ICSOC 2019)](https://doi.org/10.1007/978-3-030-33702-5_1) - paper
- [Spring for GraphQL Reference: Annotated Controllers](https://docs.spring.io/spring-graphql/reference/controllers.html) - doc
- [Spring Boot Reference: Spring for GraphQL](https://docs.spring.io/spring-boot/reference/web/spring-graphql.html) - doc
- [GraphQL: Security](https://graphql.org/learn/security/) - doc
