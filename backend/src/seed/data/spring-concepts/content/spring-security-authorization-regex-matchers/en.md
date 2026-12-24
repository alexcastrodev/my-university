---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

A rule with a regular expression protected `/item/5`. Adding `?x=1` at the end, anyone entered without login. This lesson shows why, how to write it without the hole, and why you almost never need a regex in access rules.

## Use Cases

- Review a rule with `regexMatcher` in an existing project.
- Accept only numbers, or a list of values, in an address.
- Replace `regexMatchers`, which no longer exists.

## Deep Dive

I ran everything with Spring Boot 4.2 and Spring Security 7.2, making HTTP requests to a real server.

### The hole

```java
import static org.springframework.security.web.util.matcher.RegexRequestMatcher.regexMatcher;

.requestMatchers(regexMatcher("/item/\\d+")).authenticated()
```

With the rest open (`anyRequest().permitAll()`):

| Request without login | Answer |
|---|---|
| `/item/5` | 401 |
| `/item/5?x=1` | **200, open** |

The comparison is made with the address **including what comes after the `?`**, and the expression needs to match everything. `/item/5?x=1` does not match `/item/\d+`, the rule is ignored, and the request goes to the next one. The controller does not care about the extra parameter, and answers normally.

### Without the hole

The best way is not to use a regex. A variable in the pattern can have a condition, and the `?` does not participate:

```java
.requestMatchers("/item/{id:\\d+}").authenticated()
```

It also serves for a list: `/{lang:pt|en}/news`.

If it is really necessary, accept the parameters explicitly:

```java
.requestMatchers(regexMatcher("/item/\\d+(\\?.*)?")).authenticated()
```

### Two defenses that work for any error

1. **Close the end:** `anyRequest().authenticated()`, or `denyAll()`. A regex that does not match then denies, instead of opening.
2. **Use the regex to allow, and not to forbid.** If the expression that allows is wrong, someone complains. If the one that forbids is wrong, nobody says anything.

### Validating is not authorizing

An access rule answers "who can?". If `id` needs to have 8 digits, this is validation, and its place is in the controller, with a 400 answer:

```java
@GetMapping("/item/{id}")
Item one(@PathVariable @Pattern(regexp = "\\d{8}") String id) { ... }
```

### When it still makes sense

When the condition joins several pieces of the address, or parameters after the `?`, and it is not possible to change the addresses. Leave a comment with examples of what passes and what does not, and transform each one into a test, with and without parameters.

## Trade-offs

- **A complicated expression can be slow** with an address made for this. Avoid repetition inside repetition, such as `(a+)+`.
- **It is difficult to review.** Two people read the same regex and understand different things.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 8, "Configuring authorization: Applying restrictions", section 8.4, "Selecting requests for authorization using regex matchers", p. 190-194 — doc
- [Spring Security Reference — Authorize HttpServletRequests (Matching Using Regular Expressions)](https://docs.spring.io/spring-security/reference/servlet/authorization/authorize-http-requests.html#match-by-regex) — doc
- [Spring Security API — RegexRequestMatcher](https://docs.spring.io/spring-security/reference/api/java/org/springframework/security/web/util/matcher/RegexRequestMatcher.html) — doc
- [Spring Security 5.8 Migration Guide — Authorization Migrations](https://web.archive.org/web/20240301043726/https://docs.spring.io/spring-security/reference/5.8/migration/servlet/authorization.html) — doc
- [Spring Security Reference — Web Migrations for 7.0 (AntPathRequestMatcher/MvcRequestMatcher removed, PathPatternRequestMatcher)](https://docs.spring.io/spring-security/reference/6.5/migration-7/web.html) — doc
