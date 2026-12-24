---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Old projects protect routes with `antMatchers("/hello")`, and this left `/hello/`, with a slash at the end, open. That method no longer exists, and the hole was closed. But a wrong `*` still leaves a route open today. This lesson shows what each pattern covers, tested with real requests.

## Use Cases

- Update an old configuration with `antMatchers`.
- Verify if `*` or `**` covers what you think.
- Know if a different way of writing the address escapes the rule.

## Deep Dive

I ran everything with Spring Boot 4.2 and Spring Security 7.2, making HTTP requests to a real server.

### Today: `requestMatchers`

```java
http.authorizeHttpRequests(auth -> auth
    .requestMatchers("/").permitAll()
    .requestMatchers("/articles/*").permitAll()
    .requestMatchers("/admin/**").hasRole("ADMIN")
    .anyRequest().authenticated());
```

`antMatchers`, `mvcMatchers` and `regexMatchers` were removed in Spring Security 6. The replacement of the three is `requestMatchers`.

### What each pattern covers

Two rules, `/one/*` and `/all/**`, requiring login, and the rest open:

| Request without login | Answer |
|---|---|
| `/one/a` | 401 |
| `/one/a/b` | **200, open** |
| `/one` | **200, open** |
| `/all` | 401 |
| `/all/a/b` | 401 |

`*` is **one** piece, and `**` is any number, including none. To protect an area, use `**`.

`**` can only be at the beginning or at the end. `/files/**/edit` gives an error when the application starts, and not later:

```text
PatternParseException: {*...} or ** pattern elements should be placed at the start or end of the pattern
```

### Can someone escape by changing the address?

The rule was `/hello`, with the rest open:

| Request | Answer | Why |
|---|---|---|
| `/hello/` | 404 | the controller does not accept the slash at the end |
| `/Hello` | 404 | capital letters matter |
| `/%68ello` | 401 | it is decoded before the comparison |
| `//hello`, `/./hello`, `/hello;x=1` | 400 | Spring's firewall refuses |

None of them reached the method. In versions before Spring 6, the first one reached it: the controller accepted `/hello/`, and `antMatchers("/hello")` did not see it.

### The true protection

Do not depend on remembering each address. End with a rule for everything:

```java
.anyRequest().authenticated()
```

With it, forgetting a rule makes a page ask for login, and someone complains. With `.anyRequest().permitAll()`, forgetting opens the page, and nobody complains.

### When updating

1. Change `antMatchers(...)` and `mvcMatchers(...)` to `requestMatchers(...)`, and `authorizeRequests` to `authorizeHttpRequests`.
2. Look for each `*` at the end, and ask if it should be `**`.
3. Write a test for each protected route, without login, waiting for 401.

## Trade-offs

- **If your clients use the slash at the end,** they will receive 404 when updating. Redirect with `UrlHandlerFilter`.
- **The rule on the route does not know who owns the data.** For "only my orders", use security on the method.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 8, "Configuring authorization: Applying restrictions", section 8.3, "Selecting requests for authorization using Ant matchers", p. 185-189 — doc
- [Spring Security Reference — Authorize HttpServletRequests (requestMatchers)](https://docs.spring.io/spring-security/reference/servlet/authorization/authorize-http-requests.html) — doc
- [Spring Security 5.8 Migration Guide — Authorization Migrations](https://web.archive.org/web/20240301043726/https://docs.spring.io/spring-security/reference/5.8/migration/servlet/authorization.html) — doc
- [Spring Security Reference — Web Migrations for 7.0 (AntPathRequestMatcher/MvcRequestMatcher removed, PathPatternRequestMatcher)](https://docs.spring.io/spring-security/reference/6.5/migration-7/web.html) — doc
- [Spring Framework Issue #28552 — Deprecate trailing slash match and change default value from true to false](https://github.com/spring-projects/spring-framework/issues/28552) — doc
