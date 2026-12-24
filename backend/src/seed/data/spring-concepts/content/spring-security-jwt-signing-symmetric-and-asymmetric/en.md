---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Chapter 14 lists three ways a resource server can validate a token; this chapter builds
the third one — **local validation of a cryptographically signed JWT** — and shows that
the whole design hinges on a single question: *who holds the key that produces a valid
signature?* With a **symmetric** key (HMAC, `HS256`) the answer is "both the
authorization server and every resource server", which is simple and fast but makes each
resource server capable of *minting* tokens, not just checking them. With an
**asymmetric key pair** (`RS256`) the authorization server signs with a private key and
resource servers verify with a public key that is useless for forging anything — so a
public key can be handed out, published, and rotated freely. That last step, "publish the
public key at an endpoint," is what the book improvises in section 15.2.4 and what the
ecosystem has since standardized as the **JWK Set endpoint**. The chapter closes with
custom claims: putting your own fields into the token body and reading them back on the
resource server.

## Use Cases

- Choosing signing keys for an internal system where one team owns both the
  authorization server and the resource servers (symmetric is defensible) versus a system
  where they are owned by different organizations (symmetric is not).
- Making the "local JWT validation" option from
  `spring-security-oauth2-resource-server-approaches` concrete — this concept *is* that
  option, expanded into an implementation.
- Rotating signing keys without redeploying every resource server, by moving both keys to
  the authorization server and letting resource servers fetch the public one.
- Carrying authorization-relevant data the standard claims don't cover — a user's review
  count, connection count, tenant, or originating time zone — inside the token, where the
  signature protects it from tampering.
- Migrating an `@EnableAuthorizationServer`-era `JwtTokenStore`/`JwtAccessTokenConverter`
  codebase to `JwtEncoder`/`JwtDecoder` plus a JWK set.

## Deep Dive

### A signed JWT is three Base64 parts, and signing is not encryption

A JWT has a header, a body (the claims), and a signature, each Base64URL-encoded and
joined with dots:

```
eyJhbGciOiJIUzI1NiJ9.eyJ1c2VybmFtZSI6ImRhbmllbGxlIn0.wg6LFProg7s_KvFxvnYGiZF-Mj4rr-0nJA1tVGZNn8U
   ^ header                ^ body                        ^ signature
```

The header names the algorithm, and it is the first thing you should look at when
debugging — `eyJhbGciOiJIUzI1NiIs…` decodes to `{"alg":"HS256",…}` (symmetric) and
`eyJhbGciOiJSUzI1NiIs…` decodes to `{"alg":"RS256",…}` (asymmetric). The book's own
sample responses differ in exactly that prefix between section 15.1 and section 15.2.

The signature is computed over the header and body with a key. For it to be valid it must
both be generated with the correct key **and** match the content that was signed — so an
attacker who intercepts a token and edits `"authorities": ["read"]` into
`["admin"]` invalidates the signature and the resource server rejects the call.

Critically, a signed token is **not** a secret. Anyone can Base64-decode the body and read
every claim without any key at all. Signing gives integrity and authenticity, not
confidentiality. A signed token is a **JWS**; if you also need the contents hidden you
need a **JWE** (encrypted), which this chapter does not use. Never put a password, a card
number, or anything else you wouldn't print on a postcard into a JWT body.

### Symmetric signing: one shared secret, and everyone who has it can sign

With `HS256`, the same key signs and checks. Every service that checks a token can also create one.

```java
@Bean
SecretKey signingKey(@Value("${jwt.key}") String key) {
    return new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
}

@Bean
JwtEncoder jwtEncoder(SecretKey key) {
    return NimbusJwtEncoder.withSecretKey(key).build();
}

@Bean
JwtDecoder jwtDecoder(SecretKey key) {
    return NimbusJwtDecoder.withSecretKey(key).macAlgorithm(MacAlgorithm.HS256).build();
}
```

Creating a token:

```java
Instant now = Instant.now();
JwtClaimsSet claims = JwtClaimsSet.builder()
    .issuer("https://auth.example.com")
    .subject("ana")
    .issuedAt(now)
    .expiresAt(now.plus(15, ChronoUnit.MINUTES))
    .claim("scope", "read")
    .build();

JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).build();
String token = jwtEncoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
```

The key must have at least 32 bytes. The key of the book, `MjWP5L7CiD`, has 10, and today it throws `The secret length must be at least 256 bits`. Create a random one with `openssl rand -base64 32` and keep it in a secrets vault.

### Asymmetric signing: one signer, many verifiers

With `RS256`, the **private** key signs and the **public** key checks. Whoever steals the public key cannot create a token, so you can publish it.

```mermaid
flowchart TB
    subgraph SYM["Symmetric — HS256"]
        direction TB
        AS1["Authorization server<br/>secret: MjWP5L7CiD<br/>signs"]
        RS1a["Resource server A<br/>secret: MjWP5L7CiD<br/>verifies ... and can sign"]
        RS1b["Resource server B<br/>secret: MjWP5L7CiD<br/>verifies ... and can sign"]
        H1["Hacker who reads any<br/>one config file can<br/>forge any token"]
        AS1 -->|"copy of the same secret"| RS1a
        AS1 -->|"copy of the same secret"| RS1b
        RS1a -.->|"leak"| H1
    end

    subgraph ASYM["Asymmetric — RS256"]
        direction TB
        AS2["Authorization server<br/>PRIVATE key: signs<br/>PUBLIC key: published"]
        RS2a["Resource server A<br/>public key: verifies only"]
        RS2b["Resource server B<br/>public key: verifies only"]
        H2["Hacker who steals the<br/>public key can forge<br/>nothing"]
        AS2 -->|"public key<br/>over an open endpoint"| RS2a
        AS2 -->|"public key<br/>over an open endpoint"| RS2b
        RS2a -.->|"leak"| H2
    end
```

Create the pair:

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out private.pem
openssl pkey -in private.pem -pubout -out public.pem
```

In the authorization server, publish a `JWKSource` bean. Spring reads the PEM files directly into the key types:

```java
@Bean
JWKSource<SecurityContext> jwkSource(
        @Value("${jwt.public-key}") RSAPublicKey publicKey,
        @Value("${jwt.private-key}") RSAPrivateKey privateKey) {

    RSAKey key = new RSAKey.Builder(publicKey)
        .privateKey(privateKey)
        .keyID("2026-12")
        .build();
    return new ImmutableJWKSet<>(new JWKSet(key));
}
```

```properties
jwt.public-key=file:/run/secrets/public.pem
jwt.private-key=file:/run/secrets/private.pem
```

In each service that receives tokens, only the address of the authorization server is needed. Spring discovers the public key from it:

```java
@Bean
SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
    http.authorizeHttpRequests(requests -> requests
            .requestMatchers("/orders").hasAuthority("SCOPE_read")
            .anyRequest().authenticated())
        .oauth2ResourceServer(oauth2 -> oauth2.jwt(Customizer.withDefaults()));
    return http.build();
}
```

```properties
spring.security.oauth2.resourceserver.jwt.issuer-uri=https://auth.example.com
spring.security.oauth2.resourceserver.jwt.audiences=orders
```

In Spring Boot 4, the dependency is `spring-boot-starter-security-oauth2-resource-server`.

### Size and time of each algorithm

Average of 3000 operations on my machine, with the same claims and Java 25:

| Algorithm | Token size | Sign | Check |
|---|---|---|---|
| `HS256` | 241 characters | 10 µs | 14 µs |
| `RS256`, 2048 bits | 540 characters | 707 µs | 32 µs |
| `ES256`, P-256 | 228 characters | 98 µs | 313 µs |

`ES256` gives a smaller token and signs faster, but **checking was about 10 times slower than with `RS256`**. A token is signed once and checked on every request, so measure before you change. Even so, 313 µs is little compared with a query to the database.

### Changing the key without stopping the services

The authorization server publishes the public keys in `/oauth2/jwks`. Each key has a name, the `kid`, and each token says which one signed it. To change the key:

1. Publish the new key next to the old one.
2. Start to sign with the new one.
3. Wait until the last token of the old key expires.
4. Remove the old key.

I tested it with a service that had the address of the keys:

| Situation | Result |
|---|---|
| 10 requests with the same key | the service fetched the keys 1 time |
| first token with the new key | accepted, with 1 more fetch |
| token of the old key, both published | accepted |
| token of the old key, just after removing it | **still accepted** |
| token of the old key, about 5 minutes later | 401 |

The service keeps the keys in memory. **If a private key leaks, removing it from the list is not enough at that moment:** restart the services too.

### What Spring checks in the token, and what it does not

- **Expiration, with 60 seconds of tolerance.** A token that expired 30 seconds ago was accepted, and one that expired 90 seconds ago was refused.
- **A token without `exp` is accepted.** Whoever creates the token must fill it in.
- **The algorithm.** A token signed with `HS256` using the public key as the secret, a known attack, was refused.
- **The issuer**, if you use `issuer-uri`.
- **The audience, only if you configure `audiences`.** Without it, a token issued for another service was accepted. With it, the answer was 401, with the text `The aud claim is not valid`.

### Custom claims: write and read

In the authorization server, one bean adds the claim. The `if` prevents the ID token from changing too:

```java
@Bean
OAuth2TokenCustomizer<JwtEncodingContext> tokenCustomizer() {
    return context -> {
        if (OAuth2TokenType.ACCESS_TOKEN.equals(context.getTokenType())) {
            context.getClaims().claim("tenant", "lisbon");
        }
    };
}
```

In the service, receive the `Jwt`:

```java
@GetMapping("/hello")
public String hello(@AuthenticationPrincipal Jwt jwt) {
    return "Hello! " + jwt.getClaimAsString("tenant");
}
```

Anyone can read the content of the token. Do not put anything secret in it.

### Book vs. today

The idea of the chapter is still right, but its code uses Spring Security OAuth, a project that ended in 2022. The correspondence:

| Book (Spring Security OAuth, EOL) | Today (Spring Security / Spring Authorization Server) |
| --- | --- |
| `JwtTokenStore` + `JwtAccessTokenConverter` | `JwtEncoder` (issuing side), `JwtDecoder` (validating side) |
| `converter.setSigningKey(key)` | `NimbusJwtEncoder.withSecretKey(secretKey)` / `NimbusJwtDecoder.withSecretKey(secretKey)` |
| `converter.setKeyPair(pair)` | `NimbusJwtEncoder.withKeyPair(pub, priv)`, or a `JWKSource<SecurityContext>` bean |
| `converter.setVerifierKey(pem)` | `NimbusJwtDecoder.withPublicKey(rsaPublicKey)` |
| `/oauth/token_key` + `security.oauth2.resource.jwt.key-uri` | `/oauth2/jwks` + `spring.security.oauth2.resourceserver.jwt.jwk-set-uri` |
| (nothing) | `spring.security.oauth2.resourceserver.jwt.issuer-uri`, which finds the keys by itself |
| `TokenEnhancer` + `TokenEnhancerChain` | `OAuth2TokenCustomizer<JwtEncodingContext>` bean |
| custom `JwtAccessTokenConverter.extractAuthentication` | inject `Jwt` / `JwtAuthenticationToken` and call `getClaim(...)` |
| `ResourceServerConfigurerAdapter`, `@EnableResourceServer` | `SecurityFilterChain` bean with `oauth2ResourceServer(...)` |

The Authorization Server is part of Spring Security since version 7.

## Trade-offs

- **Symmetric vs. asymmetric is a trust decision, not a performance one.** HMAC is
  simpler and faster, and if one team owns the authorization server and all resource
  servers and the key is distributed by the same mechanism that distributes database
  passwords, `HS256` is defensible. The moment a resource server is operated by someone
  you would not let issue tokens — another team, another company, a third-party
  integrator — symmetric is disqualified regardless of how convenient it is, because
  "verify" and "sign" are the same capability. The book's rule of thumb is the right one:
  if the key has to leave your system, it should not be symmetric.
- **A signed JWT trades revocation for independence.** No network call per request, no
  shared database, resource servers that keep working while the authorization server is
  down — but also no way to invalidate a token before `exp`. Short lifetimes plus refresh
  tokens are the standard mitigation; when genuine immediate revocation is a requirement,
  introspection (see `spring-security-oauth2-resource-server-approaches`) is the honest
  answer, and Spring Security lets you introspect JWT-format tokens if you want the format
  without the offline validation.
- **Everything in the token body is public.** Signing protects integrity only. Claims are
  Base64, not ciphertext — putting anything sensitive in a custom claim leaks it to the
  client, the browser's devtools, and every log that records an `Authorization` header.
  If you truly need confidentiality you need JWE, which is a different and heavier design.
- **Custom claims make the token an API you now have to version.** They are the right tool
  when the resource server would otherwise need a round-trip to the authorization server
  for a value it uses on every request. They are the wrong tool for data that changes
  faster than the token lives (a claim is a snapshot taken at issue time and cannot be
  updated), for large payloads (every request carries them, and headers have size limits),
  and for anything a downstream service could just look up. Adding a claim is easy;
  removing one after three services started reading it is not.
- **Config-time public keys make rotation theoretical.** A public key pasted into each
  resource server's properties is the simplest thing that works and the reason many
  systems have never rotated a signing key. Publishing a JWK set costs one endpoint and
  buys `kid`-based rotation with overlapping validity windows — the single highest-value
  upgrade over what the book's section 15.2.3 shows.
- **`RS256` is a good default.** Every library supports it, and checking is fast. Choose `ES256` when the size of the token matters, and confirm that all the services accept it.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 15, "OAuth 2: Using JWT and cryptographic signatures", sections 15.1-15.3, p. 361-386 — doc
- [Spring Security Reference — OAuth 2.0 Resource Server JWT (NimbusJwtDecoder, jwk-set-uri, issuer-uri, jwsAlgorithm)](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html) — doc
- [Spring Security Reference — OAuth 2.0 Resource Server Opaque Token (introspection, revocation trade-off)](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/opaque-token.html) — doc
- [Spring Security API — NimbusJwtEncoder (withSecretKey, withKeyPair RSA/EC, encode)](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/jwt/NimbusJwtEncoder.html) — doc
- [Spring Security API — MacAlgorithm (HS256/HS384/HS512)](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/jose/jws/MacAlgorithm.html) — doc
- [Spring Authorization Server Reference — Configuration Model (default endpoints, jwkSetEndpoint "/oauth2/jwks")](https://docs.spring.io/spring-authorization-server/reference/configuration-model.html) — doc
- [Spring Authorization Server Reference — How-to: Customize the OpenID Connect 1.0 UserInfo response (shows the OAuth2TokenCustomizer bean for JwtEncodingContext)](https://docs.spring.io/spring-authorization-server/reference/guides/how-to-userinfo.html) — doc
- [Spring Authorization Server Reference — How-to: Add authorities as custom claims in JWT access tokens](https://docs.spring.io/spring-authorization-server/reference/guides/how-to-custom-claims-authorities.html) — doc
- [RFC 7515 — JSON Web Signature (JWS)](https://www.rfc-editor.org/rfc/rfc7515) — doc
- [RFC 7517 — JSON Web Key (JWK) and JWK Set](https://www.rfc-editor.org/rfc/rfc7517) — doc
- [RFC 7518 — JSON Web Algorithms (HS256, RS256, ES256 registrations and key-size requirements)](https://www.rfc-editor.org/rfc/rfc7518) — doc
- [RFC 7519 — JSON Web Token (JWT)](https://www.rfc-editor.org/rfc/rfc7519) — doc
- [RFC 8414 — OAuth 2.0 Authorization Server Metadata (jwks_uri, /.well-known/oauth-authorization-server)](https://www.rfc-editor.org/rfc/rfc8414) — doc
- [GitHub — spring-attic/spring-security-oauth (archived; contains spring-security-jwt, JwtHelper/MacSigner/RsaSigner)](https://github.com/spring-attic/spring-security-oauth) — doc
