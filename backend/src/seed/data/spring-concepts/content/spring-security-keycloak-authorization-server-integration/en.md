---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Chapter 13 built an authorization server *in code*; chapters 14 and 15 built a
resource server that trusts the JWTs it mints. This chapter changes exactly one
variable: the issuer is now **Keycloak**, a real, downloadable, production-grade
identity provider, instead of a Spring class you wrote. Nothing about the resource
server's job changes — it still receives `Authorization: Bearer <jwt>`, still
validates the signature against a JWK set endpoint, still turns claims into
`GrantedAuthority` objects. What changes is *where the configuration lives*: users,
clients, scopes, roles and even the shape of the token's claims move out of Java and
into an admin console. This concept is the hands-on end of the OAuth 2 arc — the
answer to "so do I actually write an authorization server?" is usually "no, you run
one," and this is what that looks like.

## Use Cases

- Standing up a local OAuth 2 / OIDC provider for development without writing a line
  of authorization-server code — realm, client, users and roles configured in a UI.
- Pointing an existing Spring Boot resource server at a corporate identity provider
  (Keycloak, Okta, Auth0, Entra ID) — the `issuer-uri` is the only thing that
  meaningfully differs between them.
- Mapping an identity provider's *own* role model (Keycloak realm roles and client
  roles) onto Spring's `GrantedAuthority` model, so `hasAuthority(...)` and
  `@PreAuthorize` keep working unchanged.
- Enforcing "a user only touches their own data" at three different layers —
  endpoint, service method, repository query — on top of a token the application
  didn't issue.
- Migrating an application off `keycloak-spring-boot-starter`, which Keycloak
  removed.

## Deep Dive

### The scenario: three rules, two roles

An API keeps the workouts of the users:

| Request | Rule | Where the rule is |
|---|---|---|
| `POST /workout` | each user records only their own | service |
| `GET /workout` | each user sees only their own | query |
| `DELETE /workout/{id}` | only an admin | address |

```mermaid
flowchart LR
    User(["User"])
    Client["fitnessapp"]
    KC["Keycloak, realm fitness"]
    RS["Spring Boot API"]
    User -->|"logs in"| KC
    KC -->|"JWT"| Client
    Client -->|"Bearer JWT"| RS
    RS -.->|"fetches the public keys once"| KC
```

The API does not call Keycloak on every request. It checks the signature of the token by itself.

### Keycloak configured in a file

The book clicks through the console. A file is better, because it goes to Git and gives the same result on every machine. Save it as `realm/fitness.json`:

```json
{
  "realm": "fitness",
  "enabled": true,
  "roles": { "realm": [ { "name": "fitnessuser" }, { "name": "fitnessadmin" } ] },
  "clients": [ {
    "clientId": "fitnessapp",
    "publicClient": true,
    "redirectUris": [ "http://localhost:3000/*" ],
    "directAccessGrantsEnabled": true,
    "protocolMappers": [ {
      "name": "workout-api",
      "protocol": "openid-connect",
      "protocolMapper": "oidc-audience-mapper",
      "config": { "included.custom.audience": "workout-api", "access.token.claim": "true" }
    } ]
  } ],
  "users": [
    { "username": "bill", "enabled": true, "email": "bill@example.com", "firstName": "Bill", "lastName": "B",
      "credentials": [ { "type": "password", "value": "12345" } ], "realmRoles": [ "fitnessuser" ] },
    { "username": "mary", "enabled": true, "email": "mary@example.com", "firstName": "Mary", "lastName": "M",
      "credentials": [ { "type": "password", "value": "12345" } ], "realmRoles": [ "fitnessadmin" ] }
  ]
}
```

- **The realm** separates the users, roles and keys of a system. Do not use `master`: it exists to manage the others.
- **The client** is the application that asks for the tokens.
- **The mapper** puts `workout-api` in the `aud` claim, which says who the token is for.
- **`directAccessGrantsEnabled` and the passwords in the file are only for your machine.** They allow getting a token with `curl`. In production, use authorization code with PKCE.

Start Keycloak:

```bash
docker run -p 8080:8080 \
  -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD=admin \
  -v ./realm:/opt/keycloak/data/import:ro \
  quay.io/keycloak/keycloak:26.8.4 start-dev --import-realm
```

### What comes in the token

```bash
curl http://localhost:8080/realms/fitness/protocol/openid-connect/token \
  -d grant_type=password -d client_id=fitnessapp -d scope=openid \
  -d username=bill -d password=12345
```

The important part of the content, in Keycloak 26.8:

```json
{
  "iss": "http://localhost:8080/realms/fitness",
  "aud": "workout-api",
  "sub": "9982d00b-2860-438f-a7c7-e103ace64442",
  "azp": "fitnessapp",
  "scope": "openid email profile",
  "preferred_username": "bill",
  "realm_access": { "roles": ["fitnessuser"] }
}
```

The name is in `preferred_username`, and the roles in `realm_access.roles`. Spring looks for neither of them by default: it uses `sub` as the name and only `scope` as the permissions.

### The API

The dependency is `spring-boot-starter-security-oauth2-resource-server`. For the query with `authentication.name`, also add `spring-security-data`.

```properties
spring.security.oauth2.resourceserver.jwt.issuer-uri=http://localhost:8080/realms/fitness
spring.security.oauth2.resourceserver.jwt.audiences=workout-api
```

A converter translates the token of Keycloak to Spring:

```java
@Configuration
@EnableMethodSecurity
public class ResourceServerConfig {

    @Bean
    SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http.authorizeHttpRequests(requests -> requests
                .requestMatchers(HttpMethod.DELETE, "/workout/**").hasRole("fitnessadmin")
                .anyRequest().authenticated())
            .oauth2ResourceServer(oauth2 -> oauth2
                .jwt(jwt -> jwt.jwtAuthenticationConverter(keycloakConverter())));
        return http.build();
    }

    private JwtAuthenticationConverter keycloakConverter() {
        var scopes = new JwtGrantedAuthoritiesConverter();
        var converter = new JwtAuthenticationConverter();
        converter.setPrincipalClaimName("preferred_username");
        converter.setJwtGrantedAuthoritiesConverter(jwt -> {
            List<GrantedAuthority> authorities = new ArrayList<>(scopes.convert(jwt));
            Map<String, List<String>> access = jwt.getClaim("realm_access");
            if (access != null) {
                access.getOrDefault("roles", List.of()).forEach(role ->
                    authorities.add(new SimpleGrantedAuthority("ROLE_" + role)));
            }
            return authorities;
        });
        return converter;
    }

    @Bean
    SecurityEvaluationContextExtension securityEvaluationContextExtension() {
        return new SecurityEvaluationContextExtension();
    }
}
```

Two details matter here:

- **Without `setPrincipalClaimName`, the name is the `sub`,** a code such as `9982d00b-...`. The rules that compare it with `bill` would refuse everyone.
- **The converter replaces the default one.** If you return only the roles, the `SCOPE_` permissions disappear, and any rule about scopes fails.

The rules in the service and in the query:

```java
public interface WorkoutRepository extends JpaRepository<Workout, Integer> {

    @Query("SELECT w FROM Workout w WHERE w.user = ?#{authentication.name}")
    List<Workout> findAllByUser();
}

@Service
public class WorkoutService {

    private final WorkoutRepository repository;

    public WorkoutService(WorkoutRepository repository) {
        this.repository = repository;
    }

    @PreAuthorize("#workout.user == authentication.name")
    public void saveWorkout(Workout workout) {
        repository.save(workout);
    }
}
```

### Testing the rules

I ran this with Keycloak 26.8.4 and Spring Boot 4.2.1. Bill is a user, and Mary is an admin:

| Request | Status |
|---|---|
| Bill records a workout for Bill | 200 |
| Bill records a workout for Mary | 403 |
| Bill lists | 200, only his own |
| Bill deletes | 403 |
| Mary deletes | 200 |
| valid token, but the API expects another audience | 401 |

### Rules about scopes

A scope says what the **application** can do. A role says what the **user** can do. To check a scope in a method:

```java
@Bean
OAuth2AuthorizationManagerFactory<?> oauth2() {
    return new DefaultOAuth2AuthorizationManagerFactory<>();
}

@PreAuthorize("@oauth2.hasScope('email')")
public String contact() { ... }
```

### Book vs. today

| Book (2020) | Today |
|---|---|
| `standalone.sh` | `kc.sh start-dev`, or the container |
| `/auth/realms/...` | `/realms/...` |
| `JwkTokenStore`, `@EnableResourceServer` | `issuer-uri` |
| mappers that create `authorities` and `user_name` | converter in Spring |
| `#oauth2.hasScope(...)` | `@oauth2.hasScope(...)` |
| `@EnableGlobalMethodSecurity` | `@EnableMethodSecurity` |

The Keycloak library for Spring Boot, `keycloak-spring-boot-starter`, was discontinued. You do not need it: Spring Security talks to any OpenID Connect server.

## Trade-offs

- **Running an identity provider vs. writing one.** Keycloak gives you user
  federation (LDAP, Active Directory), brokering to social/enterprise identity
  providers, MFA, consent, admin UI, key rotation and token customization on day one
  — none of which the chapter-13 server had. The cost is a service to deploy,
  upgrade, back up, and whose major versions occasionally rewrite your deployment
  story, as the WildFly-to-Quarkus move did. The book's own summary lands here: you
  don't necessarily need a custom authorization server, but you should be ready for
  stakeholders who won't accept a third-party one.
- **Configuration in a console is faster to change and harder to review.** Realms,
  clients, mappers and role assignments are not in your Git history. A protocol
  mapper deleted by hand in production silently strips a claim, and the failure shows
  up as authorization rules quietly denying (or, worse, permitting) — which is why
  realistic setups export realm configuration as JSON, or drive it with the admin
  REST API or Terraform, rather than clicking.
- **Adapting the identity provider to the client library vs. the reverse.** The book
  renames Keycloak's claims to `authorities`/`user_name` to please Spring Security
  OAuth. That works, but it makes the realm library-specific: another consumer of the
  same realm now sees duplicated, non-standard claims. Mapping on the Spring side
  with a `JwtAuthenticationConverter` keeps the realm standard and pushes the quirk
  into one bean in one application — better isolation, at the cost of a few more
  lines per service.
  ```java
  converter.setPrincipalClaimName("preferred_username");
  ```
- **Realm roles vs. client roles is an architecture decision, not a naming one.**
  Realm roles (`realm_access.roles`) are global to the tenant and land in every
  token; client roles (`resource_access.<clientId>.roles`) are scoped to one
  application. Realm roles are simpler and what the book uses; client roles keep one
  service's role vocabulary from leaking into everyone else's tokens, which matters
  once you have more than a handful of services.
- **Long-lived tokens are a testing convenience that becomes a production hole.** The
  book raises the token lifespan so tokens don't expire mid-experiment and says so
  explicitly — production tokens should live minutes. Since a JWT is validated
  offline against the JWK set, there is no per-request revocation check; lifetime
  *is* the revocation window.
- **Three enforcement layers is pedagogically useful and operationally debatable.**
  Endpoint, service and repository rules in one app demonstrates the range, but it
  also means an auditor must read three files to know who can delete a workout. The
  book concedes the delete rule "would be the same" at the service layer. Pick a
  layer per concern and be consistent; scattering is a teaching device.
- **Standard OIDC beats a vendor adapter, and the last decade proved it.** The chapter
  treats Keycloak as "a thing that exposes a token endpoint and a JWKS endpoint," so
  swapping in Okta, Auth0 or Entra ID is a change of `issuer-uri` and a claim-mapping
  tweak. Applications that reached for `keycloak-spring-boot-starter` instead got a
  tighter integration and then a removal to migrate off.

## Documentation Links

- [Spring Security in Action (Manning, 2020) — Chapter 18, "Hands-on: An OAuth 2 application", sections 18.1-18.4, p. 434-466](https://www.manning.com/books/spring-security-in-action) — doc
- [Keycloak — Downloads (current version)](https://www.keycloak.org/downloads) — doc
- [Keycloak — Migrating to the Quarkus distribution (/auth context path removed, kc.sh, providers directory)](https://www.keycloak.org/migration/migrating-to-quarkus) — doc
- [Keycloak Blog — Deprecation of Keycloak adapters (Feb 2022)](https://www.keycloak.org/2022/02/adapter-deprecation) — doc
- [Keycloak Blog — Update on deprecation of Keycloak adapters (Mar 2023)](https://www.keycloak.org/2023/03/adapter-deprecation-update) — doc
- [Keycloak — Securing applications: OpenID Connect endpoints and discovery document](https://www.keycloak.org/securing-apps/oidc-layers) — doc
- [Keycloak — Server Administration Guide (realms, the master realm, clients, roles, protocol mappers)](https://www.keycloak.org/docs/latest/server_admin/index.html) — doc
- [Keycloak Blog — Keycloak 26.2.0 released (Direct Access Grant disabled by default for new clients)](https://www.keycloak.org/2025/04/keycloak-2620-released) — doc
- [Keycloak Issue #30226 — Admin UI: disable Direct Access Grant by default when creating a new client](https://github.com/keycloak/keycloak/issues/30226) — doc
- [Spring Security Reference — OAuth 2.0 Resource Server JWT (issuer-uri, audiences, JwtAuthenticationConverter, JwtGrantedAuthoritiesConverter)](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html) — doc
- [Spring Security API — JwtAuthenticationConverter (setPrincipalClaimName defaults to "sub")](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/server/resource/authentication/JwtAuthenticationConverter.html) — doc
- [Spring Security Reference — Spring Data integration (SecurityEvaluationContextExtension)](https://docs.spring.io/spring-security/reference/servlet/integrations/data.html) — doc
- [Spring Blog — Spring Security OAuth reaches End-of-Life (1 Jun 2022)](https://spring.io/blog/2022/06/01/spring-security-oauth-reaches-end-of-life/) — doc
