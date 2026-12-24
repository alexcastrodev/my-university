---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

"Sign in with Google" takes a few lines in Spring. But, in my test, whoever clicked on sign out came back in **without typing the password**. And the login did not work with the two servers on `localhost`. This lesson follows the login step by step, with a real provider, and solves the two.

## Use Cases

- Put login with Google, GitHub or the company's server.
- Understand the error that returns to `/login?error`.
- Do a sign out that really signs out.

## Deep Dive

I ran everything with Spring Boot 4.2 and a Spring Authorization Server on the same machine.

### The path

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Your application
    participant P as Provider (Google, GitHub)
    B->>A: GET /me
    A-->>B: go to the provider, with a state
    B->>P: login and password
    P-->>B: go back, with a code
    B->>A: code and state
    A->>P: exchanges the code for tokens
    P-->>A: ID token and access token
    A-->>B: session cookie
```

Your application never sees the password. It receives a **code**, which serves only once, and exchanges it for tokens directly with the provider, outside the browser.

### The configuration

The dependency is `spring-boot-starter-security-oauth2-client` (the old name, without `security`, still works, but is deprecated).

```yaml
spring:
  security:
    oauth2:
      client:
        registration:
          google:
            client-id: ${GOOGLE_CLIENT_ID}
            client-secret: ${GOOGLE_CLIENT_SECRET}
          company:
            client-id: my-app
            client-secret: ${COMPANY_SECRET}
            scope: openid,profile,email
        provider:
          company:
            issuer-uri: https://login.example.com
```

```java
@Bean
SecurityFilterChain security(HttpSecurity http) throws Exception {
    return http
        .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
        .oauth2Login(Customizer.withDefaults())
        .build();
}
```

Spring already knows Google, GitHub, Facebook, X and Okta. For another provider, `issuer-uri` is enough: the application reads the addresses from it when it starts. If the provider is down at that moment, the application **does not start**.

At the provider, register the return address exactly: `https://yoursite/login/oauth2/code/google`.

### Who entered?

```java
@GetMapping("/me")
String me(@AuthenticationPrincipal OidcUser user) {
    return user.getSubject();
}
```

GitHub does not use OpenID Connect: there, receive an `OAuth2User`, and the identifier is the attribute `id`.

Save the user by **`sub`** together with the provider. It never changes. The email can change, may be missing (in my test it came `null`, even when asking for the scope), and may not be verified: joining accounts by it lets someone take another person's.

The permissions that arrived were `OIDC_USER` and `SCOPE_...`, and no role. "Who is an administrator" is your decision: load it from your database.

### Protections that you already have

| | Prevents |
|---|---|
| `state` | someone finishing on your browser a login that they started |
| `nonce` | reusing an old ID token |
| PKCE (`code_challenge`) | using a stolen code |

All three were in the address, without configuring anything. With a changed `state`, the answer was `/login?error`.

### Sign out that does not sign out

I clicked on sign out and opened `/me` again: I entered **without a password**. The session of your application ended, but the provider's did not, and it returned a new code immediately. On a shared computer, this is a problem.

```java
var logout = new OidcClientInitiatedLogoutSuccessHandler(clientRegistrationRepository);
logout.setPostLogoutRedirectUri("{baseUrl}/");
http.logout(l -> l.logoutSuccessHandler(logout));
```

Now the browser also passes through the provider, and `/me` asked for the password. The return address needs to be registered there. Google and GitHub do not offer this path: warn the user, or ask for the login again with `prompt=login` where it is accepted.

### `/login?error` only on your machine

With the application on `localhost:18080` and the provider on `localhost:19000`, the login always failed. **Cookies do not separate ports**: the two use `JSESSIONID`, and one erased the session of the other, with the `state` inside. Open one of them through `127.0.0.1`, or change the name:

```properties
server.servlet.session.cookie.name=APP_SESSION
```

## Trade-offs

- **You depend on the provider.** If it goes down, nobody enters. Think of a second way.
- **Login is not an API.** An API that receives tokens is a *resource server*, with another configuration.
- **Secrets outside the code,** in environment variables, and one registration per environment.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 12, "How does OAuth 2 work?", section 12.5, "Implementing a simple single sign-on application", p. 299-315 — doc
- [Spring Security Reference — OAuth2 Client: Core Interfaces and Classes (ClientRegistration, ClientRegistrationRepository)](https://docs.spring.io/spring-security/reference/servlet/oauth2/client/core.html) — doc
- [Spring Security Reference — OAuth2 Log In: Core Configuration](https://docs.spring.io/spring-security/reference/servlet/oauth2/login/core.html) — doc
- [Spring Security Reference — OAuth2 Log In: Advanced Configuration](https://docs.spring.io/spring-security/reference/servlet/oauth2/login/advanced.html) — doc
- [Spring Security Reference — OAuth2 Client: Authorization Grants (Authorization Code, PKCE, redirect-uri templates)](https://docs.spring.io/spring-security/reference/servlet/oauth2/client/authorization-grants.html) — doc
- [Spring Security API — ClientRegistration.Builder](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/client/registration/ClientRegistration.Builder.html) — doc
- [Spring Security API — CommonOAuth2Provider](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/config/oauth2/client/CommonOAuth2Provider.html) — doc
- [Spring Security API — OAuth2AuthenticationToken](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/client/authentication/OAuth2AuthenticationToken.html) — doc
- [Spring Security API — OidcUser](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/core/oidc/user/OidcUser.html) — doc
- [Spring Security 5.8 Migration Guide — Authorization Migrations (authorizeRequests to authorizeHttpRequests)](https://web.archive.org/web/20240301043726/https://docs.spring.io/spring-security/reference/5.8/migration/servlet/authorization.html) — doc
- [spring-security Issue #8906 — Deprecate ClientRegistration.redirectUriTemplate](https://github.com/spring-projects/spring-security/issues/8906) — doc
