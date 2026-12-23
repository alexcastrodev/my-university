---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

Guarantee that whoever is logged in only reaches **their own** data. Roles answer "can this person see invoices?". What is missing is "can they see **this** invoice?". It is the first item of the OWASP list for APIs (*Broken Object Level Authorization*), also known by its old name, IDOR.

## Use Cases

- Any endpoint with an id in the path, in the query or in the body.
- Applications with several customers in the same database.
- Reviewing an API that already has `hasRole` everywhere and seems protected.

## Deep Dive

### The flaw

```java
@GetMapping("/invoices/{id}")
Invoice get(@PathVariable long id) {
    return repository.findById(id).orElseThrow(NotFound::new);
}
```

There is a login, there is a role, and `anyRequest().authenticated()` is there. The user `ana`, who owns 10 invoices, asked for ids 1 to 1,100:

| | 200 | Invoices of someone else |
|---|---|---|
| `findById(id)` | 1,000 | **990** |
| `findByIdAndOwner(id, user)` | 10 | 0 |

No attack tool: a loop. And nothing appears in the log, because every answer was a 200.

### Put the owner in the query

```java
interface Invoices extends JpaRepository<Invoice, Long> {
    Optional<Invoice> findByIdAndOwner(Long id, String owner);
}

@GetMapping("/invoices/{id}")
Invoice get(@PathVariable long id, Authentication user) {
    return repository.findByIdAndOwner(id, user.getName()).orElseThrow(NotFound::new);
}
```

What belongs to someone else is never loaded, so it cannot leak through a log, an error message or a later line of code. The owner comes from the **authentication**, never from a parameter of the request.

### 404 or 403

With the query above, someone else's invoice answers **404**, the same as one that does not exist. With a check after loading, it answers 403, and the same loop received:

> 200 = 10, **403 = 990**, 404 = 100

Nobody read anything, but the difference between 403 and 404 told how many invoices exist. Prefer 404 for what the user should not know about. 403 is good when they already know it exists: a document of their own team, which they can see and not edit.

### `@PostAuthorize` does not undo

```java
@Transactional
@PostAuthorize("returnObject.owner == authentication.name")
public Invoice changeNote(long id, String note) {
    var invoice = repository.findById(id).orElseThrow(NotFound::new);
    invoice.setNote(note);
    return invoice;
}
```

Ana tried to change someone else's invoice:

| | |
|---|---|
| Answer | **403** |
| In the database | **the note she wrote** |

It happened with and without `@Transactional`. The check comes after the method, and by default it is **outside** the transaction, which has already been committed. The test that only looks at the status passes.

Use `@PostAuthorize` only for reading. For writing, search with the owner first, or put the condition in the command itself:

```sql
UPDATE invoice SET note = ? WHERE id = ? AND owner = ?   -- 0 rows: 404
```

### The nested id

```java
@GetMapping("/invoices/{id}/items/{item}")
Item get(@PathVariable long id, @PathVariable long item, Authentication user) {
    repository.findByIdAndOwner(id, user.getName()).orElseThrow(NotFound::new);
    return items.findById(item).orElseThrow(NotFound::new);   // of which invoice?
}
```

It checks the invoice and forgets that the item needs to be **of that invoice**. `GET /invoices/1/items/500`, with 1 belonging to Ana and 500 to someone else, returned the item. The query needs to connect everything:

```java
@Query("""
    select t from Item t join Invoice i on i.id = t.invoiceId
    where t.id = :item and i.id = :invoice and i.owner = :owner""")
Optional<Item> findMine(long item, long invoice, String owner);
```

### Where else the id appears

- **In the body:** `{"invoiceId": 500}` in a `POST /payments`.
- **In a list:** `POST /invoices/export` with `[1, 2, 500]`. Check whether the number found equals the number asked for.
- **In another format of the same thing:** the PDF, the CSV, the preview, the file link.
- **In a field that should not be accepted:** `{"owner": "ana"}` in an update. Receive a record with only the fields that can change, never the entity.
- **In queues and scheduled tasks**, which run without a logged-in user.

### The test that finds the forgotten ones

The flaw is an **absence**, so nobody sees it in a review. Make the test go through all the routes:

```java
@Autowired RequestMappingHandlerMapping requestMappingHandlerMapping;

@Test
void nobodyReadsWhatBelongsToOthers() {
    requestMappingHandlerMapping.getHandlerMethods().keySet().stream()
        .filter(m -> m.getMethodsCondition().getMethods().contains(RequestMethod.GET))
        .flatMap(m -> m.getPatternValues().stream())
        .filter(p -> p.contains("{"))
        .forEach(p -> assertThat(statusAs("ana", withIdsOfRui(p))).as(p).isEqualTo(404));
}
```

In the example application, with 6 routes with an id, it pointed out 4 problems: the invoice without a check, the **PDF** of the same invoice, the nested item, and the 403 that reveals existence. A new endpoint enters the test without anyone remembering.

For nested routes, also test the mixture: your invoice with someone else's item. It was the only combination that found that flaw.

### A second layer

With many tables and many people writing queries, someone will forget the filter. PostgreSQL can apply it by itself, with *Row-Level Security* (see `postgresql-row-level-security`): a query without the filter comes back empty, instead of complete.

## Trade-offs

- **A UUID is not authorization.** It makes guessing difficult, but ids leak in links, logs, screenshots and in the API itself. It is good as an addition.
- **Owner in the query or a central service?** For "the row is mine", the query is enough. With sharing, teams and inheritance, repeating the rule in each query leads to mistakes: see `authorization-models-rbac-abac-rebac-and-policy-engines`.
- **Support staff need to see everything.** Create separate endpoints, with their own role and an audit record. An `if (isAdmin)` in each query becomes the next flaw.
- **Log the refusals.** Many 404s from the same user on sequential ids is someone walking through your database.
- **Caches forget the user.** If the key is only the id, the first person's answer goes to the second.

## Documentation Links

- [OWASP API Security Top 10, API1:2023 Broken Object Level Authorization](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/) - doc
- [OWASP: Insecure Direct Object Reference Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html) - doc
- [Spring Security: Method Security](https://docs.spring.io/spring-security/reference/servlet/authorization/method-security.html) - doc
