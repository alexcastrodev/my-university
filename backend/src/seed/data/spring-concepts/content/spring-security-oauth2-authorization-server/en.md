---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Understand how to *build* the component that issues access tokens — the OAuth 2
authorization server — and how the same server serves several grant types purely
through client registration. The book does this with one annotation
(`@EnableAuthorizationServer`) plus a `ClientDetailsService`, which is the clearest
possible illustration of the design; it is also the single most out-of-date piece of
code in the entire book, because the project that annotation belongs to,
**Spring Security OAuth**, was end-of-lifed and archived, and building an
authorization server today means `RegisteredClient`/`RegisteredClientRepository`
beans from **Spring Authorization Server** — which, as of Spring Security 7.0, has
itself been folded back into Spring Security. This concept covers both: the book's
model as a conceptual map, and the current API as the thing you'd actually write.

## Use Cases

- Standing up an in-house authorization server because the system needs to issue its
  own tokens rather than delegate to GitHub/Okta/Keycloak — the mirror image of the
  client side in `spring-security-oauth2-client-and-sso`.
- Deciding, per client application, which grant types that client may use — the
  authorization server needs no per-grant code, only per-client registration.
- Migrating a real `@EnableAuthorizationServer` codebase (there are still many) onto
  Spring Authorization Server, and discovering mid-migration that the password grant
  it depended on is deliberately not implemented.
- Understanding what a resource server is actually trusting: the tokens validated in
  `spring-security-oauth2-resource-server-approaches` and
  `spring-security-jwt-signing-symmetric-and-asymmetric` are the tokens this server
  mints.

## Deep Dive

### Where the authorization server sits

Only the authorization server knows the passwords of the users and the secrets of the clients. Only it issues tokens.

```mermaid
flowchart LR
    User(["User"])
    Client["Client application"]
    AS["Authorization server"]
    RS["Resource server"]
    User -->|"logs in"| AS
    Client -->|"client_id + secret + code"| AS
    AS -->|"access token"| Client
    Client -->|"Bearer token"| RS
    RS -.->|"fetches the public key"| AS
```

### The smallest server that works

In Spring Boot 4, add `spring-boot-starter-security-oauth2-authorization-server`. No Java class is needed:

```yaml
spring:
  security:
    user:
      name: ana
      password: "{bcrypt}$2a$10$..."
    oauth2:
      authorizationserver:
        issuer: https://auth.example.com
        client:
          web:
            registration:
              client-id: web
              client-secret: "{bcrypt}$2a$10$..."
              client-authentication-methods: client_secret_basic
              authorization-grant-types: authorization_code, refresh_token
              redirect-uris: https://app.example.com/login/oauth2/code/web
              scopes: openid, read
```

The properties create the login page, the endpoints, a signing key and the client. The secret needs a prefix that says how it was stored, such as `{bcrypt}`. Without the prefix, the application starts, but **the first token request throws** `there is no default password encoder configured`.

### Authorization code: the user logs in on the server

1. The client sends the user to `/oauth2/authorize`, with the `code_challenge` of PKCE.
2. The user logs in on the page of the authorization server.
3. The server returns to the registered `redirect_uri` with a code.
4. The client exchanges the code for a token in `/oauth2/token`.

The code works only once. The lesson on OAuth 2 fundamentals shows the answers for a repeated code, a wrong `code_verifier` and a different `redirect_uri`.

### Client credentials: no user

Register a separate client with `client_credentials`:

```bash
curl -u service:secret -d "grant_type=client_credentials&scope=info" https://auth.example.com/oauth2/token
```

The token has the name of the client in `sub`, because there is no user. It has no refresh token: the client asks for another one.

### What you lose when the server restarts

By default, everything stays in memory. I restarted the server and used the refresh token from before:

| Configuration | Refresh token after restarting | Signing key |
|---|---|---|
| default | 400 `invalid_grant` | a new one |
| key read from a PEM file | 400 `invalid_grant` | the same |
| clients and authorizations in the database | 200 | depends on the key |

With the default, each deployment logs all the users out. With two copies of the server, each one would have its own key and its own codes. **In production, use the database and a fixed key.** The lesson on JWT signing shows how to read the key from a file.

### The configuration with a database

```java
@Configuration
public class AuthorizationServerConfig {

    @Bean
    @Order(1)
    SecurityFilterChain authorizationServer(HttpSecurity http) throws Exception {
        http
            .oauth2AuthorizationServer(server -> {
                http.securityMatcher(server.getEndpointsMatcher());
                server.oidc(Customizer.withDefaults());
            })
            .authorizeHttpRequests(requests -> requests.anyRequest().authenticated())
            .exceptionHandling(errors -> errors.defaultAuthenticationEntryPointFor(
                new LoginUrlAuthenticationEntryPoint("/login"),
                new MediaTypeRequestMatcher(MediaType.TEXT_HTML)));
        return http.build();
    }

    @Bean
    @Order(2)
    SecurityFilterChain login(HttpSecurity http) throws Exception {
        http
            .authorizeHttpRequests(requests -> requests.anyRequest().authenticated())
            .formLogin(Customizer.withDefaults());
        return http.build();
    }

    @Bean
    RegisteredClientRepository clients(JdbcOperations jdbc) {
        return new JdbcRegisteredClientRepository(jdbc);
    }

    @Bean
    OAuth2AuthorizationService authorizations(
            JdbcOperations jdbc, RegisteredClientRepository clients) {
        return new JdbcOAuth2AuthorizationService(jdbc, clients);
    }
}
```

The JAR of Spring Security has the scripts of the tables:

- `org/springframework/security/oauth2/server/authorization/client/oauth2-registered-client-schema.sql`
- `org/springframework/security/oauth2/server/authorization/oauth2-authorization-schema.sql`

If you show the consent screen, also use `oauth2-authorization-consent-schema.sql` and a `JdbcOAuth2AuthorizationConsentService` bean.

Registering a client:

```java
RegisteredClient web = RegisteredClient.withId(UUID.randomUUID().toString())
    .clientId("web")
    .clientSecret(passwordEncoder.encode(secret))
    .clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_BASIC)
    .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
    .authorizationGrantType(AuthorizationGrantType.REFRESH_TOKEN)
    .redirectUri("https://app.example.com/login/oauth2/code/web")
    .scope("read")
    .build();
clients.save(web);
```

### One client for each application

- **Do not share a client between applications.** If one secret leaks, all of them are at risk, and the log does not show who used it.
- **Do not put `client_credentials` and `authorization_code` in the same client.** I tested it: the client received a token with the scope `read` without any user. An endpoint that checks only the scope would show the data of a user to that token.

### Book vs. today

The project of the book, Spring Security OAuth, ended on June 1, 2022. The replacement, Spring Authorization Server, became part of Spring Security in version 7.

| Book | Today |
|---|---|
| `spring-cloud-starter-oauth2` | `spring-boot-starter-security-oauth2-authorization-server` |
| `@EnableAuthorizationServer` | `http.oauth2AuthorizationServer(...)` |
| `ClientDetails` | `RegisteredClient` |
| `ClientDetailsService` | `RegisteredClientRepository` |
| `JdbcClientDetailsService` | `JdbcRegisteredClientRepository` |
| token as a UUID, in a `TokenStore` | signed JWT, and `OAuth2AuthorizationService` |
| `/oauth/authorize`, `/oauth/token` | `/oauth2/authorize`, `/oauth2/token` |
| `password` grant | does not exist: 400 `unsupported_grant_type` |

## Trade-offs

- **"Grant type is just client registration" is the book's best insight and it
  survives the rewrite.** In both APIs the server contains zero per-grant code — you
  enable a grant by listing it on a client. That's why the chapter can cover four
  grant types in twenty pages, and why the modern `RegisteredClient` builder reads so
  similarly despite sharing no types with the old one.
- **A wrong grant name gives no error at startup.** I registered `hocus_pocus` in the properties, and the server started. The error appears only when someone asks for it: 400 `unsupported_grant_type`. In Java, use the constants of `AuthorizationGrantType`.
- **In-memory client storage is a study aid in both eras.** `InMemoryClientDetailsService`
  and `InMemoryRegisteredClientRepository` are both documented as
  development/testing-only; the JDBC variants (`JdbcClientDetailsService`,
  `JdbcRegisteredClientRepository`) are the real-world answer, and the modern one
  needs its schema installed and client secrets `PasswordEncoder`-encoded (the
  `{noop}` prefix in the examples above is a deliberate demo shortcut, not a pattern).
- **Opaque UUID tokens vs. JWT by default is a real architectural change, not a
  detail.** The book's UUID token forces the resource server to consult the
  authorization server (or a shared database) on every request — hence chapter 14's
  three validation strategies. A self-contained signed JWT lets the resource server
  validate offline against the JWK set, which is faster and decoupled but makes
  revocation genuinely hard. Neither default is universally right; today's default
  just picked the other side.
- **Sharing a client registration across applications, or across user-consent and
  machine-only grants, is a security defect.** Per-app registration buys individual
  auditing, blast-radius isolation on a leaked secret, and scope separation. Adding
  `client_credentials` next to `authorization_code` on the same scope hands the
  client user-level access with no user present.
- **Building your own authorization server is a bigger commitment than the chapter's
  page count suggests** — and the Spring team said so out loud in 2019 when they first
  declined to support it. A hosted or off-the-shelf identity provider (Keycloak,
  Auth0, Okta, Entra ID) is the default choice; Spring Authorization Server earns its
  place when you need full control of the token, the consent UX, or the deployment,
  or when licensing/hosting costs dominate.
- **Do not start a project with version 1.5 of Spring Authorization Server.** It is the last one as a separate project. The new versions come with Spring Security.

## Documentation Links

- [Spring Security in Action (Manning, 2020) — Chapter 13, "OAuth 2: Implementing the authorization server", sections 13.1-13.7, p. 318-337](https://www.manning.com/books/spring-security-in-action) — doc
- [Spring Security Reference — OAuth2 Authorization Server (Spring Security 7)](https://docs.spring.io/spring-security/reference/servlet/oauth2/authorization-server/index.html) — doc
- [Spring Authorization Server Reference — Getting Started](https://docs.spring.io/spring-authorization-server/reference/getting-started.html) — doc
- [Spring Authorization Server Reference — Core Model / Components (RegisteredClient, RegisteredClientRepository)](https://docs.spring.io/spring-authorization-server/reference/core-model-components.html) — doc
- [Spring Authorization Server Reference — Configuration Model (AuthorizationServerSettings, default endpoints)](https://docs.spring.io/spring-authorization-server/reference/configuration-model.html) — doc
- [Spring Authorization Server Reference — Overview (supported grant types)](https://docs.spring.io/spring-authorization-server/reference/overview.html) — doc
- [Spring Blog — Spring Security OAuth 2.0 Roadmap Update (14 Nov 2019)](https://spring.io/blog/2019/11/14/spring-security-oauth-2-0-roadmap-update/) — doc
- [Spring Blog — End-of-Life for Spring Security OAuth (7 May 2020)](https://spring.io/blog/2020/05/07/end-of-life-for-spring-security-oauth/) — doc
- [Spring Blog — Spring Security OAuth reaches End-of-Life (1 Jun 2022)](https://spring.io/blog/2022/06/01/spring-security-oauth-reaches-end-of-life/) — doc
- [Spring Blog — Spring Authorization Server 1.0 is now GA (22 Nov 2022)](https://spring.io/blog/2022/11/22/spring-authorization-server-1-0-is-now-ga/) — doc
- [Spring Blog — Spring Authorization Server moving to Spring Security 7.0 (11 Sep 2025)](https://spring.io/blog/2025/09/11/spring-authorization-server-moving-to-spring-security-7-0/) — doc
- [GitHub — spring-attic/spring-security-oauth (archived, EOL README)](https://github.com/spring-attic/spring-security-oauth) — doc
- [GitHub Wiki — Spring Security OAuth 2.0 Features Matrix (password/implicit "Not implemented [deprecated from OAuth 2.1]")](https://github.com/spring-projects/spring-security/wiki/OAuth-2.0-Features-Matrix) — doc
- [Spring Security API — AuthorizationGrantType](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/core/AuthorizationGrantType.html) — doc
