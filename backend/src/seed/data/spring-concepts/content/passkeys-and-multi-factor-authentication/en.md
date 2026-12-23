---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A password is a secret that the user types, and what can be typed can be typed on the wrong site. A **passkey** is a key pair: the private one stays on the device, the public one goes to the server, and the browser only signs for the domain where the key was created.

Spring Security has passkeys in `webAuthn()` and, since version 7, a way to require **more than one factor** in the whole application or in a single operation.

This concept turns on both and tests what matters: a login from a false origin, a repeated response and an operation that asks for the password again. The outputs come from Spring Boot 4.2.1 with Spring Security 7.2.1, with an emulated authenticator.

## Use Cases

- **Login without a password**, with the fingerprint, the face or the PIN of the device.
- **Requiring two factors** from those who still use a password.
- **Confirming again before something sensitive**: a transfer, a change of e-mail.

## Deep Dive

### Turning on passkeys

```xml
<dependency>
  <groupId>org.springframework.security</groupId>
  <artifactId>spring-security-webauthn</artifactId>
</dependency>
```

```java
@Bean
SecurityFilterChain security(HttpSecurity http) throws Exception {
    return http
        .authorizeHttpRequests(a -> a.anyRequest().authenticated())
        .formLogin(Customizer.withDefaults())
        .webAuthn(w -> w
            .rpName("My Shop")
            .rpId("shop.example")
            .allowedOrigins("https://shop.example"))
        .build();
}
```

`rpId` is the domain to which the keys belong. Choose it carefully: changing it later invalidates every registered passkey.

### What travels

Registration requires a user who is already logged in. The server sends the options, and the device creates the pair:

```json
{"challenge": "wNWLetj-...", "rp": {"id": "localhost", "name": "Shop"},
 "authenticatorSelection": {"residentKey": "required", "userVerification": "preferred"}, ...}
```

At login, the options come with an empty `allowCredentials`: the server does not ask who the user is, and the device offers the keys it has for that domain. The answer is a signature over the **challenge** and the **origin**.

### Three logins

| Attempt | Result |
|---|---|
| correct origin, new challenge | `200`, authorities `[FACTOR_WEBAUTHN, ROLE_USER]` |
| signed in `http://localhost.evil.com:8080` | `401` |
| the correct response, sent again in another session | `401` |

The second is phishing. The third is someone who captured the traffic. Neither depends on the user noticing anything, and that is the difference from a code typed on a page. In a real browser, the second does not even reach the server: the key is not offered to another domain.

### Where the keys are stored

By default, **in memory**: a restart deletes every passkey. In production, declare the two JDBC repositories:

```java
@Bean
PublicKeyCredentialUserEntityRepository passkeyUsers(JdbcOperations jdbc) {
    return new JdbcPublicKeyCredentialUserEntityRepository(jdbc);
}

@Bean
UserCredentialRepository passkeys(JdbcOperations jdbc) {
    return new JdbcUserCredentialRepository(jdbc);
}
```

The public key is not a secret. Whoever steals this table cannot log in with it.

### Requiring two factors

Each form of login gives its own authority: `FACTOR_PASSWORD`, `FACTOR_OTT` (a single-use link or code), `FACTOR_WEBAUTHN`. One annotation requires more than one in every rule:

```java
@Configuration
@EnableMultiFactorAuthentication(authorities = {
    FactorGrantedAuthority.PASSWORD_AUTHORITY,
    FactorGrantedAuthority.OTT_AUTHORITY
})
class MfaConfig { }
```

| Step | `GET /me` |
|---|---|
| password only | `302 /login?factor.type=ott&factor.reason=missing` |
| password and code | `200`, `[FACTOR_OTT, FACTOR_PASSWORD, ROLE_USER]` |

Spring Security knows which factor is missing and sends the user to the right place.

### Asking again before something sensitive

The factor stores when it was obtained. A rule can require that it be recent:

```java
var recentPassword = AuthorizationManagerFactories.multiFactor()
    .requireFactor(f -> f.passwordAuthority().validDuration(Duration.ofMinutes(5)))
    .build();

http.authorizeHttpRequests(a -> a
    .requestMatchers("/transfer").access(recentPassword.authenticated())
    .anyRequest().authenticated());
```

With a limit of 3 seconds, for the test:

```
/transfer right after:    200
/transfer after 3.5 s:    302 /login?factor.type=password&factor.reason=expired
/me at the same moment:   200
```

The session continues to be valid. Only the sensitive operation asks for the password again, and a stolen session is worth less.

### Recovery is part of the login

The user loses the phone. If the way back is an e-mail with a link, the security of the account is that of the e-mail, however good the passkey is. The same applies to a login page that keeps the password as an alternative: Ulqinaku and others showed, in 2021, that attackers can take the user to the weaker method.

- Encourage registering **two** passkeys, on different devices.
- Notify by another channel when a key is added or removed.
- After most people have a passkey, let the user turn off the password.

## Trade-offs

- **A passkey already is two factors for many cases.** The device (what you have) and the fingerprint or PIN (what you are or know). But `userVerification` is `preferred`, so a device without it is accepted. Whoever needs a guarantee has to check that flag.
- **Synchronized or tied to the device.** The ones synchronized by Apple, Google or a password manager are not lost with the phone, and are as protected as that account. Physical keys do not synchronize, and require a spare one.
- **It requires HTTPS and a stable domain.** `localhost` is the exception for development.
- **No scheme is better in everything.** Bonneau and others compared dozens of alternatives to passwords, in 2012, and none kept all of their benefits. The password loses in security and wins in needing nothing.

## Documentation Links

- [The Quest to Replace Passwords (Bonneau, Herley, van Oorschot and Stajano, IEEE S&P 2012)](https://doi.org/10.1109/sp.2012.44) - paper
- [Is Real-time Phishing Eliminated with FIDO? (Ulqinaku, Assal, Abdou, Chiasson and Capkun, USENIX Security 2021)](https://doi.org/10.3929/ethz-b-000521513) - paper
- [Spring Security Reference: Passkeys](https://docs.spring.io/spring-security/reference/servlet/authentication/passkeys.html) - doc
- [Spring Security Reference: Multi-Factor Authentication](https://docs.spring.io/spring-security/reference/servlet/authentication/mfa.html) - doc
- [Web Authentication Level 3, W3C](https://www.w3.org/TR/webauthn-3/) - doc
