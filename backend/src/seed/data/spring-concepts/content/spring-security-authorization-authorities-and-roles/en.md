---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

For Spring Security, a role and a permission are the same thing: a text saved with the user. The only difference is a prefix, `ROLE_`, which some methods add by themselves. Mixing them denies access to whoever should have it. This lesson shows the four combinations, and when to use each type.

## Use Cases

- Understand an unexpected 403 of an administrator.
- Choose between roles and permissions.
- Make the administrator able to do everything that a manager does.

## Deep Dive

I ran everything with Spring Boot 4.2 and Spring Security 7.2.

### Two ways of saving

```java
User.withUsername("bia").password(hash).roles("ADMIN").build();            // stores ROLE_ADMIN
User.withUsername("leo").password(hash).authorities("orders:read").build(); // stores orders:read
```

`.roles("ADMIN")` adds `ROLE_`. `.authorities(...)` saves exactly what you wrote.

### Two ways of asking

| The user has | The rule asks | Result |
|---|---|---|
| `ROLE_ADMIN` | `hasRole("ADMIN")` | passes |
| `ROLE_ADMIN` | `hasAuthority("ROLE_ADMIN")` | passes |
| `ROLE_ADMIN` | `hasAuthority("ADMIN")` | **403** |
| `ADMIN` | `hasRole("ADMIN")` | **403** |

The last one is common when the roles come from a database or from a token, without the prefix. And `hasRole("ROLE_ADMIN")` does not even start:

```text
ROLE_ADMIN should not start with ROLE_ since ROLE_ is automatically prepended when using hasRole.
```

To discover the reason for a 403, print what the user really has: `authentication.getAuthorities()`.

### Role or permission?

| | Role | Permission |
|---|---|---|
| Says | who the person is | what they can do |
| Example | `ADMIN` | `orders:read` |
| Changes in the code | when a role gains a power | never: only the list of the role changes |

```java
.requestMatchers("/admin/**").hasRole("ADMIN")
.requestMatchers(HttpMethod.GET, "/orders/**").hasAuthority("orders:read")
.requestMatchers("/reports/**").hasAnyRole("ADMIN", "MANAGER")
```

Start with roles, if there are two or three. When someone asks for "a manager who cannot delete", move to permissions: the code asks for `orders:delete`, and the database says which roles have it.

### One role inside another

So as not to write `hasAnyRole("ADMIN", "MANAGER", "USER")` everywhere:

```java
@Bean
static RoleHierarchy roleHierarchy() {
    return RoleHierarchyImpl.withDefaultRolePrefix()
        .role("ADMIN").implies("MANAGER")
        .role("MANAGER").implies("USER")
        .build();
}
```

Now `hasRole("USER")` also accepts whoever is `ADMIN`. It is valid for the routes and, with the bean declared, also for the annotations on the methods.

### Changes do not take effect immediately

The permissions are loaded at login, and stay in the session or in the token. If you remove the role from someone, they continue with it until the session ends or the token expires. For urgent cases, end the sessions of the user.

### Deny everything

`denyAll()` serves to close the end of the list, `anyRequest().denyAll()`, or to turn off a route for a while.

## Trade-offs

- **A role does not say whose the data is.** `hasRole("USER")` lets any user see the order of another. Verify the owner on the method.
- **Many permissions are difficult to manage.** Group them in roles, and give roles to people.
- **Use constants or an enum for the names.** `order:read` and `orders:read` compile the same way.

## Lab

In this lab you get two classes with empty methods and four tests that form a small table of combinations. Your job is to grant admin privileges in different ways and check access with `hasRole` and `hasAuthority`. The core idea is the asymmetry of the `ROLE_` prefix: `hasRole("ADMIN")` looks for the authority `"ROLE_ADMIN"`, while `hasAuthority("ADMIN")` looks for the literal text `"ADMIN"`, and mixing them up silently denies access.

**The scenario**

Users with the "same" admin privilege written in different ways, and authorization checks without a servlet filter or a web request.

- `AuthorityGrantor`: builds `UserDetails` with `grantAdminRole`, `grantAdminAuthorityWithoutRolePrefix` and `grantAdminRoleUsingRolesBuilder`, all still throwing `UnsupportedOperationException`.
- `AccessChecks`: has `isGrantedByRole` and `isGrantedByAuthority`, which evaluate a user's authorities with `AuthorityAuthorizationManager`.
- `AuthorityGrantorTest` and `AccessChecksTest`: check the granted authorities and the four grant-and-check combinations.

**What you will do, step by step**

1. **Grant with the prefix (TODO-00).** In `grantAdminRole`, build the user with `User.withUsername(...).password(...).authorities("ROLE_ADMIN").build()`. It is exactly the string `hasRole("ADMIN")` looks for.
2. **Grant without the prefix (TODO-01).** In `grantAdminAuthorityWithoutRolePrefix`, use `.authorities("ADMIN")`. It is the common mistake: it satisfies `hasAuthority("ADMIN")` but not `hasRole("ADMIN")`.
3. **Check by role (TODO-02).** In `isGrantedByRole`, create a `UsernamePasswordAuthenticationToken(user, null, user.getAuthorities())` and evaluate it with `AuthorityAuthorizationManager.hasRole(role).authorize(...).isGranted()`.
4. **Check by authority (TODO-03).** In `isGrantedByAuthority`, do the same with `AuthorityAuthorizationManager.hasAuthority(authority)`, which compares the literal text with no prefix.

**How you know you are done**

`mvn test` is green. You should be able to fill in the table of four combinations from memory (grant `ROLE_ADMIN` or `ADMIN`, check by role or by authority) and explain which ones pass and why.

**Optional challenges**

- **TODO-04:** implement `grantAdminRoleUsingRolesBuilder` with `.roles("ADMIN")`, which adds `ROLE_` by itself. Passing an already prefixed value here throws at build time.

**Prerequisites:** basic Spring Framework and `UserDetails`/`GrantedAuthority` (see the user management lab).

**How to run it:** clone the repository, go into `spring-concepts/spring-security-authorization-authorities-and-roles` and run `mvn test`. The tests fail with `UnsupportedOperationException` until you resolve the TODOs in both classes.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 7, "Configuring authorization: Restricting access", section 7.1, p. 153-171 — doc
- [Spring Security Reference — Authorize HttpServletRequests](https://docs.spring.io/spring-security/reference/servlet/authorization/authorize-http-requests.html) — doc
- [Spring Security API — WebExpressionAuthorizationManager](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/web/access/expression/WebExpressionAuthorizationManager.html) — doc
- [Spring Security 5.8 Migration Guide — Authorization Migrations](https://web.archive.org/web/20240301043726/https://docs.spring.io/spring-security/reference/5.8/migration/servlet/authorization.html) — doc
