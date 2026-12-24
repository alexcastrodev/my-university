---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

`@PreAuthorize` protects the method, whoever calls it. But there are two situations in which the annotation is there, and **is not checked**: a call from inside the same class, and a `final` method. This lesson tests the two, and shows when `@PostAuthorize` arrives too late.

## Use Cases

- Let each user see only their own data.
- Verify if an annotation is really protecting.
- Return a masked value, in place of an error.

## Deep Dive

I ran everything with Spring Boot 4.2 and Spring Security 7.2.

### Turn it on, and use it

Without `@EnableMethodSecurity` in a configuration class, the annotations are ignored without warning.

```java
@Service
class Orders {

    @PreAuthorize("hasAuthority('orders:delete')")
    public void delete(long id) { ... }

    @PreAuthorize("#owner == authentication.name")
    public List<Order> of(String owner) { ... }

    @PostAuthorize("returnObject.owner == authentication.name")
    public Order one(long id) { ... }
}
```

`#owner` is the parameter with this name, and `returnObject` is the answer.

### Where it does not protect

The user `ana` is not an administrator, and the method has `@PreAuthorize("hasRole('ADMIN')")`:

| Call | Answer |
|---|---|
| Directly, from another class | 403 |
| From another method of the **same class** | **200, executed** |
| `final` method | **200, executed** |

Spring puts an object in front of yours, the proxy, and it is the proxy that checks. An internal call (`this.admin()`) does not pass through it, and a `final` method cannot be replaced by it.

So: put the annotation on the method that is called **from outside**, do not use `final`, and write a test that calls the bean with a user without permission. In Kotlin the methods are `final` by default: use the `kotlin-spring` plugin.

### `@PostAuthorize` arrives afterwards

The method that I annotated with it writes a row, and returns something from another user. The answer was 403, and **the write had already happened**.

Use it only for reading: search for the order, and check the owner. For anything that writes, use `@PreAuthorize`. If you need to load the data to decide, call another bean in the expression:

```java
@PreAuthorize("@orderAccess.isOwner(#id, authentication.name)")
public void cancel(long id) { ... }
```

The rule becomes normal Java, simple to test.

### The 403 that became 500

If you have an `@ExceptionHandler(Exception.class)`, it also catches the denied access. In my test, the client received **500** with `AuthorizationDeniedException`. Handle it before the general one:

```java
@ExceptionHandler(AccessDeniedException.class)
void denied(AccessDeniedException e) { throw e; }
```

Throwing it again returns the decision to Spring Security, which answers 401 or 403.

### Mask, in place of refusing

```java
class Mask implements MethodAuthorizationDeniedHandler {
    public Object handleDeniedInvocation(MethodInvocation call, AuthorizationResult result) {
        return "***";
    }
}

@PreAuthorize("hasRole('ADMIN')")
@HandleAuthorizationDenied(handlerClass = Mask.class)
public String taxNumber() { ... }
```

With `Mask` declared as a bean, `ana` received `***` and a 200 answer. It serves for one field hidden inside a page that they can see.

### Route or method?

Use **both**. The route closes the areas (`/admin/**`), and works even for a new controller that someone forgot to annotate. The method checks the data, and also protects whoever calls through a queue or a scheduled task.

## Trade-offs

- **A method without an annotation is open.** Method security does not have a "deny the rest".
- **The expressions are text.** An error in the name only appears when executing. Keep them short, or call a bean.
- **To filter lists, filter in the database query.** Bringing everything to discard later is slow, and `@PreFilter` has its own traps.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 16, "Global method security: Pre- and postauthorizations", sections 16.1-16.4, p. 388-412 — doc
- [Spring Security Reference — Method Security](https://docs.spring.io/spring-security/reference/servlet/authorization/method-security.html) — doc
- [Spring Security API — EnableMethodSecurity](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/config/annotation/method/configuration/EnableMethodSecurity.html) — doc
- [Spring Security API — EnableGlobalMethodSecurity (deprecated)](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/config/annotation/method/configuration/EnableGlobalMethodSecurity.html) — doc
- [Spring Security 5.8 Migration Guide — Authorization Migrations](https://web.archive.org/web/20240301043726/https://docs.spring.io/spring-security/reference/5.8/migration/servlet/authorization.html) — doc
- [Spring Security 6.5 Migration Guide — Compile With -parameters](https://docs.spring.io/spring-security/reference/6.5/migration/servlet/authorization.html) — doc
