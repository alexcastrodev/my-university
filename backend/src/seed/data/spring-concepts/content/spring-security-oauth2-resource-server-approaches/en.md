---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Understand the last component of the OAuth 2 puzzle: the **resource server**, the
application that holds the user's data and must decide whether to honor an access
token it *did not issue and cannot inspect on its own*. That single constraint —
"someone handed me an opaque string, is it real, and who does it belong to?" —
generates exactly three answers, and the book walks two of them: ask the
authorization server on every request (**remote token check**), or share a datastore
with the authorization server (**blackboarding**). The third, validating a
cryptographic signature locally with no round-trip at all, is chapter 15's job (see
`spring-security-jwt-signing-symmetric-and-asymmetric`). Today the first approach is
standardized as **OAuth 2.0 Token Introspection (RFC 7662)** and configured with
`.opaqueToken(...)`; the third is `.jwt(...)`; and blackboarding survives only as a
custom `OpaqueTokenIntrospector`, never as the book's `TokenStore`.

## Use Cases

- Protecting a REST API with `Authorization: Bearer ...` when tokens come from an
  authorization server you run (`spring-security-oauth2-authorization-server`) or a
  third-party IdP (Keycloak, Auth0, Okta, Entra ID).
- Choosing a validation strategy under a real constraint: "we must be able to revoke
  a token within seconds" pushes you to introspection; "the API must survive the IdP
  being down" pushes you to signature validation.
- Migrating an existing `@EnableResourceServer` / `ResourceServerConfigurerAdapter`
  service off the end-of-life Spring Security OAuth project.
- Deciding whether the shared token table your team inherited (the blackboarding
  pattern) should be kept, replaced by introspection, or replaced by JWTs.
- Reading the token's identity and scopes inside a controller — `JwtAuthenticationToken`
  / `BearerTokenAuthentication`, `SCOPE_` authorities — instead of re-parsing headers.

## Deep Dive

### The resource server's one hard problem

The resource server receives a token and needs two answers: **is it valid**, and **what does it allow?** Today there are two ways to know:

```mermaid
flowchart LR
    Client["Client"]
    RS["Resource server"]
    AS["Authorization server"]
    Client -->|"Bearer token"| RS
    RS -->|"introspection: asks on every request"| AS
    RS -.->|"JWT: fetches the public key and keeps it"| AS
```

### Check a JWT locally

The token has the data and a signature. The resource server fetches the public key once and checks the signature by itself:

```java
@Bean
SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
    http.authorizeHttpRequests(requests -> requests
            .requestMatchers("/hello").hasAuthority("SCOPE_read")
            .anyRequest().authenticated())
        .oauth2ResourceServer(oauth2 -> oauth2.jwt(Customizer.withDefaults()));
    return http.build();
}
```

```properties
spring.security.oauth2.resourceserver.jwt.issuer-uri=https://auth.example.com
```

Each scope becomes an authority with the prefix `SCOPE_`.

### Ask the authorization server: introspection

The resource server sends the token to the authorization server, which answers whether it is still valid. The standard is RFC 7662. It works with any format, including an opaque token, which is only a random text:

```java
.oauth2ResourceServer(oauth2 -> oauth2.opaqueToken(Customizer.withDefaults()))
```

```properties
spring.security.oauth2.resourceserver.opaquetoken.introspection-uri=https://auth.example.com/oauth2/introspect
spring.security.oauth2.resourceserver.opaquetoken.client-id=orders-api
spring.security.oauth2.resourceserver.opaquetoken.client-secret=${INTROSPECTION_SECRET}
```

The answer:

```json
{
  "active": true,
  "sub": "app",
  "scope": "read",
  "client_id": "app",
  "exp": 1798080543
}
```

The resource server is also a client, with its own id and secret. Without them, the endpoint answered 401. That is good: an open endpoint would let anyone test stolen tokens.

### The two ways, compared

I tested both with Spring Boot 4.2 and Spring Security 7.2, with the servers on the same machine. The third column keeps each answer in memory for 10 seconds:

| | JWT | Introspection | Introspection with cache |
|---|---|---|---|
| Time per request (median) | 0.25 ms | 57 ms | 0.14 ms |
| Just after revoking the token | **still accepted** | 401 | still accepted, for up to 10 s |
| Authorization server down, token used before | accepted | **401** | accepted, for up to 10 s |
| Authorization server down, first request | error | error | error |
| Starts with the authorization server down | yes | yes | yes |
| Accepts an opaque token | no | yes | yes |

**Of the 57 ms, 55 are not from the network.** On each call, the authorization server checks the secret of the resource server with BCrypt, which is slow on purpose. Without the hash, the median was 1.8 ms. This also uses the CPU of the authorization server on every request of your API.

### A cache for introspection

Here with Caffeine. An error is not stored, so an invalid token is asked about again:

```java
@Bean
OpaqueTokenIntrospector introspector(
        @Value("${spring.security.oauth2.resourceserver.opaquetoken.introspection-uri}") String uri,
        @Value("${spring.security.oauth2.resourceserver.opaquetoken.client-id}") String id,
        @Value("${spring.security.oauth2.resourceserver.opaquetoken.client-secret}") String secret) {

    OpaqueTokenIntrospector remote = SpringOpaqueTokenIntrospector
        .withIntrospectionUri(uri).clientId(id).clientSecret(secret).build();

    Cache<String, OAuth2AuthenticatedPrincipal> cache = Caffeine.newBuilder()
        .maximumSize(10_000)
        .expireAfterWrite(Duration.ofSeconds(10))
        .build();

    return token -> cache.get(token, remote::introspect);
}
```

The time of the cache is how long a revoked token still works. Choose it with that in mind.

### When the authorization server is down, the answer can mislead

With introspection, the failure is a server error, and the answer should be 500. In my test it was **401**. The reason: Spring Boot sends the error to `/error`, and that address also required a login. The client then thinks that the token is bad, and logs the user out.

Release the error page, and the answer becomes 500:

```java
@Bean
@Order(0)
SecurityFilterChain errorPage(HttpSecurity http) throws Exception {
    http.securityMatcher("/error")
        .authorizeHttpRequests(requests -> requests.anyRequest().permitAll());
    return http.build();
}
```

### Book vs. today

- **`@EnableResourceServer` does not exist anymore.** It was from Spring Security OAuth, which ended in 2022. Use `oauth2ResourceServer(...)`.
- **`/oauth/check_token` became `/oauth2/introspect`.**
- **The shared database has no replacement.** The book calls it blackboarding: the two servers read the same table of tokens, with `JdbcTokenStore`. Spring Security does not have this class. If you find it in an old system, move to JWT or to introspection with a cache.

## Trade-offs

- **JWT is fast, but you cannot cancel it.** A revoked token works until it expires. Use short times, such as 5 to 15 minutes.
- **Introspection cancels at once, but depends on the other server.** If it goes down, your API goes down too. A cache of a few seconds reduces both the time and the dependency.
- **If the tokens are opaque, there is no choice.** Only introspection can read them.
- **For most APIs, start with JWT.** Use introspection where a revoked token cannot work even for a few minutes, such as payments.

## Documentation Links

- [Spring Security in Action (Manning, 2020) — Chapter 14, "OAuth 2: Implementing the resource server", sections 14.1-14.4, p. 341-359](https://www.manning.com/books/spring-security-in-action) — doc
- [Spring Security Reference — OAuth 2.0 Resource Server (overview: JWT vs Opaque Tokens)](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/index.html) — doc
- [Spring Security Reference — OAuth 2.0 Resource Server: Opaque Token (RFC 7662 introspection)](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/opaque-token.html) — doc
- [Spring Security Reference — OAuth 2.0 Resource Server: JWT](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html) — doc
- [Spring Security API — OpaqueTokenIntrospector ("query a backing store of tokens, for example a distributed cache")](https://docs.spring.io/spring-security/reference/api/java/org/springframework/security/oauth2/server/resource/introspection/OpaqueTokenIntrospector.html) — doc
- [Spring Security API — SpringOpaqueTokenIntrospector](https://docs.spring.io/spring-security/reference/api/java/org/springframework/security/oauth2/server/resource/introspection/SpringOpaqueTokenIntrospector.html) — doc
- [Spring Authorization Server Reference — Protocol Endpoints (OAuth2 Token Introspection Endpoint, default paths)](https://docs.spring.io/spring-authorization-server/reference/protocol-endpoints.html) — doc
- [Spring Authorization Server Reference — Core Model / Components (OAuth2AuthorizationService, JdbcOAuth2AuthorizationService)](https://docs.spring.io/spring-authorization-server/reference/core-model-components.html) — doc
- [GitHub Wiki — OAuth 2.0 Migration Guide (@EnableResourceServer to oauth2ResourceServer)](https://github.com/spring-projects/spring-security/wiki/OAuth-2.0-Migration-Guide) — doc
- [GitHub — spring-security issue #9381, "Introduce JdbcTokenStore" (closed as duplicate; never ported)](https://github.com/spring-projects/spring-security/issues/9381) — doc
- [Spring Boot Reference — Spring Security (spring-boot-starter-oauth2-resource-server auto-configuration)](https://docs.spring.io/spring-boot/reference/web/spring-security.html) — doc
- [RFC 7662 — OAuth 2.0 Token Introspection](https://datatracker.ietf.org/doc/html/rfc7662) — doc
