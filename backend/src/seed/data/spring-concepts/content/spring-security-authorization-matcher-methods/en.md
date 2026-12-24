---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

The rules of Spring Security are read from top to bottom, and the **first that matches decides**. One line in the wrong place opened `/admin` to everyone in my test, without any warning. This lesson shows the order, a rule per method that `HEAD` goes around, and why a simple error can appear as 401.

## Use Cases

- Write the access rules of an API.
- Discover why a protected route is open.
- Understand a 401 that should be 404 or 500.

## Deep Dive

I ran everything with Spring Boot 4.2 and Spring Security 7.2, making HTTP requests to a real server.

### The order

```java
http.authorizeHttpRequests(auth -> auth
    .requestMatchers("/admin/health").permitAll()      // the specific one first
    .requestMatchers("/admin/**").hasRole("ADMIN")
    .requestMatchers(HttpMethod.POST, "/orders").hasAuthority("orders:write")
    .anyRequest().authenticated());                    // always the last
```

I wrote it the other way around, with the general one on top:

```java
.requestMatchers("/**").permitAll()
.requestMatchers("/admin").hasRole("ADMIN")   // never read
```

`GET /admin` without login answered **200**. The application started without an error. Spring only complains when `anyRequest()` comes before another: `Can't configure requestMatchers after anyRequest`.

### A rule per method leaves `HEAD` out

```java
.requestMatchers(HttpMethod.GET, "/secret").authenticated()
.anyRequest().permitAll()
```

| Request without login | Answer |
|---|---|
| `GET /secret` | 401 |
| `HEAD /secret` | **200, and the method was executed** |

Spring answers `HEAD` with the same method as the `GET`. The body does not go, but the headers do, and everything that the method does happens. Protect the address without specifying the method, and only then specify what is freer:

```java
.requestMatchers(HttpMethod.GET, "/articles/**").permitAll()
.requestMatchers("/articles/**").hasRole("EDITOR")
```

### What if no rule matches?

Without `anyRequest()`, an address without a rule was **denied**: 401 without login, and 403 with login. It is a safe default, but write the last line anyway, for whoever reads.

### 401 or 403?

| | Meaning |
|---|---|
| 401 | I do not know who you are |
| 403 | I know who you are, and you cannot |

A surprise: sending a **wrong password** to a `permitAll()` route gives 401. The password is verified before the rules. If a public page fails only for some users, look at the header that they send.

### Why did a 404 become 401?

On a public route, I called an address that does not exist, and another with an exception. Both answered **401**. When there is an error, the server makes an internal request to `/error`, which also passes through the rules, and it was protected. With this line, they went back to being 404 and 500:

```java
.dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
```

It frees only the internal request, and not whoever types `/error`.

### Conditions in the address

`{id:\d+}` only accepts numbers, and a variable can enter the rule:

```java
.requestMatchers("/users/{name}").access((auth, ctx) -> new AuthorizationDecision(
    auth.get().getName().equals(ctx.getVariables().get("name"))))
```

`ana` reached `/users/ana`, and received 403 in `/users/bia`.

## Trade-offs

- **Few and wide rules are safer** than one per address. Divide by prefix: `/admin/**`, `/api/**`.
- **Test without login too.** A test only with an administrator does not notice an open door.
- **For rules about the data,** use security on the method (see `spring-security-method-security-preauthorization-and-postauthorization`).

## Lab

In this lab you get an empty `SecurityConfig` (every method throws `UnsupportedOperationException`) and a small admin API that is already built. Your job is to write the authorization rules in the right order. The core idea is to feel in practice that `requestMatchers()` rules are evaluated in declaration order and the first match wins: a broad matcher declared before a more specific one swallows the specific one without any warning.

**The scenario**

An admin API with three endpoints protected by different roles, tested with `MockMvc` and HTTP Basic.

- `AdminController`: exposes `GET /admin/dashboard`, `GET /admin/health` and `GET /reports`.
- `SecurityConfig`: what you implement. It needs a `PasswordEncoder`, an in-memory `UserDetailsService` and the `SecurityFilterChain`.
- `SecurityConfigTest`: checks 200, 401 and 403 for each combination of user and route.
- `MatcherShadowingDemonstrationTest`: builds its own configuration, deliberately in the wrong order (`/admin/**` before `/admin/health`), and asserts that `/admin/health` returns 401. It is independent of your code and passes from the start: it is there so you see the bug before you avoid it.

**What you will do, step by step**

1. **Provide the encoder and the users (TODO-00 and TODO-01).** Return a `BCryptPasswordEncoder` and an `InMemoryUserDetailsManager` with `admin/admin123` (`ROLE_ADMIN`), `manager/manager123` (`ROLE_MANAGER`) and `user/user123` (`ROLE_USER`), built with `User.withUsername(...).password(passwordEncoder.encode(...)).authorities(...)`.
2. **Declare the narrow rule first (TODO-02).** Inside `authorizeHttpRequests(...)`, put `/admin/health` with `permitAll()` before any other rule. This is where the lesson of the lab lives.
3. **Declare the broad rule right after (TODO-03 and TODO-04).** `/admin/**` with `hasRole("ADMIN")`, immediately after TODO-02, and `/reports` with `hasRole("MANAGER")`.
4. **Close with an explicit catch-all (TODO-05).** `anyRequest().denyAll()`, so every unplanned path is denied in a way that is visible in review, not through an implicit default.
5. **Enable Basic and return the chain (TODO-06 and TODO-07).** Use `httpBasic(Customizer.withDefaults())`, disable CSRF with `csrf(AbstractHttpConfigurer::disable)` and return `http.build()`.

**How you know you are done**

`mvn test` is all green. You can explain why `/admin/health` answers 200 without credentials in your configuration and 401 in the broken one, and why a wrong password on `/admin/health` still gives 401 (`permitAll()` skips authorization, not authentication).

**Optional challenges**

- **TODO-08:** change the `/reports` rule to `hasAnyRole("MANAGER", "ADMIN")` so admins can reach it too, without changing its position among the rules.

**Prerequisites:** basic Spring Framework, `hasRole()`/`hasAuthority()` (the authorities and roles lab) and `MockMvc`.

**How to run it:** clone the repository, go into the lab folder and run `mvn test`. Until the TODOs are done, the `SecurityConfigTest` tests fail (the context does not even start, because the methods throw `UnsupportedOperationException`), and only the demonstration test passes.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 8, "Configuring authorization: Applying restrictions", sections 8.1-8.2, p. 172-184 — doc
- [Spring Security Reference — Authorize HttpServletRequests (requestMatchers)](https://docs.spring.io/spring-security/reference/servlet/authorization/authorize-http-requests.html) — doc
- [Spring Security 5.8 Migration Guide — Authorization Migrations](https://web.archive.org/web/20240301043726/https://docs.spring.io/spring-security/reference/5.8/migration/servlet/authorization.html) — doc
- [Spring Security API — RequestMatcher](https://docs.spring.io/spring-security/reference/api/java/org/springframework/security/web/util/matcher/RequestMatcher.html) — doc
