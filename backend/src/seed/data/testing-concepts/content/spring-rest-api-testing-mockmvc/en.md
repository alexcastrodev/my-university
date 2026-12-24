---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`MockMvc` calls your controller without opening a port. It is quick and verifies the route, the validation, the status and the JSON. This lesson shows how to use it and two problems it can hide: a password in the response and an error handled differently from the real server.

## Use Cases

- Guarantee that an invalid request receives 400.
- Verify the exact JSON that a client receives.
- Test the 404 of a missing item.

## Deep Dive

I ran everything with Spring Boot 4.2.1.

### A test of the controller

```java
@WebMvcTest(CustomerController.class)
class CustomerControllerTest {
  @Autowired MockMvc mvc;
  @MockitoBean CustomerService service;

  @Test
  void returnsTheCustomer() throws Exception {
    when(service.find(1L)).thenReturn(new Customer("ana@example.com", "Ana"));

    mvc.perform(get("/customers/1"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Ana"));
  }
}
```

`@WebMvcTest` starts only the web part. The service does not exist there, so `@MockitoBean` provides a substitute.

### The test above passes with a password in the response

My controller returned the entity directly. This was the real body:

```json
{"credit": 0, "email": "a@x.com", "id": null, "name": "Ana", "passwordHash": "s3cr3t"}
```

| Verification | Result |
|---|---|
| `jsonPath("$.name").value("Ana")` | **passes** |
| `content().json(...)` | **passes**: it ignores extra fields |
| `content().json(..., JsonCompareMode.STRICT)` | fails |

`jsonPath` only looks at the field you ask for. In at least one test per route, compare everything:

```java
.andExpect(content().json("""
    {"id": 1, "name": "Ana", "email": "ana@example.com"}
    """, JsonCompareMode.STRICT));
```

And the correction in the code: return a record only with the public fields, and not the entity.

### Test the refusals

They are the tests that most find errors, because nobody tries by hand:

| Request | With `@Valid` | Without `@Valid` |
|---|---|---|
| `{"email": "x", "name": ""}` | 400 | **201**: it saved |
| broken JSON | 400 | 400 |
| without `Content-Type` | 415 | 415 |

The rules in the record (`@Email`, `@NotBlank`) do nothing without `@Valid` in the parameter. Spring gives no warning. Only a test shows it.

### An error without handling

A controller threw `IllegalStateException`, and no `@ExceptionHandler` handled it:

| Where | What happens |
|---|---|
| `MockMvc` | `perform` **throws** `ServletException`; there is no status 500 to verify |
| real server | response 500, with the JSON of the error page |

To test the real 500, use a server:

```java
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
class ErrorPageTest {
  @Autowired RestTestClient client;

  @Test
  void answers500() {
    client.get().uri("/broken").exchange()
        .expectStatus().is5xxServerError();
  }
}
```

Errors handled by a `@RestControllerAdvice` work normally in `MockMvc`: `@WebMvcTest` loads this class.

## Trade-offs

- **The service is a mock.** This test does not prove that the data arrives at the database. Have a complete test of the main path.
- **Comparing the whole JSON breaks when you add a field.** That is the idea: whoever adds it decides if it can be public.
- **Do not test Spring.** One test per route and per refusal is enough. The combinations of a rule are tested without the web.

## Lab

In this lab you get `ItemController` and `ItemServiceImpl` **already built and working**. Your job is to test the controller at the web layer with `MockMvc`, with the real service replaced by a Mockito mock through `@WebMvcTest`. The core idea is to feel what a slice does: it loads only the MVC infrastructure and the controller you name, and you script the collaborator per test, without starting the whole application.

**The scenario**

An item catalog exposed by a REST API.

- `ItemController`: `GET /items` returns the list and `GET /items/{id}` returns the item, or 404 through `ResponseEntity.notFound()` when it does not exist.
- `ItemService`: the interface the controller receives through its constructor (`findAll()` and `findById(Long)`, which returns `Optional<Item>`).
- `ItemServiceImpl`: the real implementation, a `@Service` with three items. The slice never loads it, and that is exactly what one of the tests will prove.
- `Item`: a record with `id`, `name` and `category`.
- `ItemControllerTest`: uses `@WebMvcTest(ItemController.class)`, a `MockMvc` and a `@MockitoBean ItemService`.

**What you will do, step by step**

1. **List items (TODO-00).** Script `itemService.findAll()` to return two `Item`s of your choosing. Do `GET /items`, check `status().isOk()` and use `jsonPath` to check the array has size 2 and `$[0].name` matches the first item.
2. **Get an existing item (TODO-01).** Script `itemService.findById(1L)` with `Optional.of(...)`. Do `GET /items/1`, check 200 and compare `$.id` and `$.name` with the item's fields.
3. **Get a missing item (TODO-02).** Script `findById(999L)` to return `Optional.empty()`, do `GET /items/999` and check `status().isNotFound()`. The controller maps absence to 404, never to a null body with 200.
4. **Prove what the slice does not load (TODO-03).** Wrap `applicationContext.getBean(ItemServiceImpl.class)` in `assertThrows(NoSuchBeanDefinitionException.class, ...)`. If it passes, `@WebMvcTest` loaded the web layer only, the opposite of what `@SpringBootTest` would do for the same controller.

**How you know you are done**

`mvn test` is all green. You can explain why `ItemServiceImpl` is absent from the context, why without the `@MockitoBean` the test would not even start (the controller needs an `ItemService`) and what the test in step 4 teaches about the scope of a slice.

**Optional challenges**

- **TODO-04:** use `Mockito.verify(itemService)` to prove `getById(...)` called `itemService.findById(...)` with exactly the id from the path variable, not just that the response looked right.

**Prerequisites:** the Test Doubles: Stubs and Mocking lab (Mockito `when`/`verify`) and reading `ItemController`, `ItemService` and `ItemServiceImpl` in `src/main/java` before writing any test.

**How to run it:** clone the repository, go into `testing-concepts/spring-rest-api-testing-mockmvc` and run `mvn test` (or, from the root, `mvn -pl testing-concepts/spring-rest-api-testing-mockmvc test`). The test methods start with `fail("TODO-NN: not implemented yet")`, so the red tests are your checklist.

## Documentation Links

- [Testing the Web Layer with MockMvc — Spring Boot reference](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html#testing.spring-boot-applications.with-mock-environment) — doc
- [`@WebMvcTest` auto-configuration — Spring Boot reference](https://docs.spring.io/spring-boot/appendix/test-auto-configuration/index.html) — doc
- [`@MockitoBean` / `@MockitoSpyBean` (replaces `@MockBean`) — Spring Framework](https://docs.spring.io/spring-framework/reference/testing/annotations/integration-spring/annotation-mockitobean.html) — doc
- [MockMvc / `MockMvcResultMatchers` — Spring Framework testing](https://docs.spring.io/spring-framework/reference/testing/mockmvc.html) — doc
- [JUnit in Action, 3rd Ed. — Ch. 18, "Testing a REST API," pp. 359–372 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) — doc
