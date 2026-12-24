---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A `UserDetailsManager` can find a user, but something still has to decide whether
the password they typed matches the one on file — without ever storing or
comparing raw passwords. `PasswordEncoder` is the contract Spring Security uses for
that decision, and `DelegatingPasswordEncoder` is what lets an application support
several encoding algorithms at once instead of being locked into one forever.

## Use Cases

- Storing passwords as a one-way hash instead of cleartext, so a database leak
  doesn't hand out usable credentials.
- Migrating an application from a weaker algorithm to a stronger one without a
  disruptive mass password reset — existing hashes keep validating under the old
  algorithm while new signups get the new one.
- Tuning the cost of a hashing algorithm (iterations, memory, parallelism) to
  balance brute-force resistance against acceptable login latency for your
  hardware.

## Deep Dive

### The `PasswordEncoder` contract

```java
public interface PasswordEncoder {
    String encode(CharSequence rawPassword);
    boolean matches(CharSequence rawPassword, String encodedPassword);
    default boolean upgradeEncoding(String encodedPassword) {
        return false;
    }
}
```

`encode()` creates the form that is stored. `matches()` checks a typed password against it, and never undoes the hash.

`upgradeEncoding()` answers whether a stored hash is weaker than the current configuration. `BCryptPasswordEncoder(12)` answered `true` for a hash created with 10. When it is `true`, and there is a `UserDetailsPasswordService` bean, Spring Security stores a new hash right after the next successful login. With `InMemoryUserDetailsManager`, which implements this interface, a user stored as `{noop}12345` became `{bcrypt}...` after the first login.

### Built-in implementations, from weakest to strongest

- `NoOpPasswordEncoder` — stores passwords in cleartext. Only ever appropriate for
  throwaway examples; never for anything real.
- `StandardPasswordEncoder` — SHA-256-based, **deprecated**; kept only so legacy
  applications using it still compile and validate existing hashes.
- `Pbkdf2PasswordEncoder` — PBKDF2, a slow key-derivation function; a solid choice
  when FIPS certification is a requirement.
- `BCryptPasswordEncoder` — bcrypt, tunable via a strength/log-rounds parameter
  (iteration count = 2^logRounds); the long-standing default.
- `SCryptPasswordEncoder` — scrypt, a memory-hard function (tunable CPU cost,
  memory cost, parallelization, key length, salt length) that resists
  custom-hardware (GPU/ASIC) cracking attempts better than bcrypt or PBKDF2.

```java
PasswordEncoder p1 = new BCryptPasswordEncoder();            // default strength
PasswordEncoder p2 = new BCryptPasswordEncoder(12);           // stronger, slower
PasswordEncoder p3 = new SCryptPasswordEncoder(16384, 8, 1, 32, 64);
// cpuCost, memoryCost, parallelization, keyLength, saltLength
```

### `DelegatingPasswordEncoder`: one encoder, many algorithms

Rather than committing every password in the system to a single algorithm forever,
`DelegatingPasswordEncoder` prefixes each stored hash with `{id}` and routes
`matches()` to whichever encoder that id maps to — so different rows in the same
table can be hashed with different algorithms:

```java
@Bean
public PasswordEncoder passwordEncoder() {
    Map<String, PasswordEncoder> encoders = new HashMap<>();
    encoders.put("noop", NoOpPasswordEncoder.getInstance());
    encoders.put("bcrypt", new BCryptPasswordEncoder());
    encoders.put("scrypt", new SCryptPasswordEncoder());
    return new DelegatingPasswordEncoder("bcrypt", encoders); // "bcrypt" = default for encode()
}
```

A hash like `{bcrypt}$2a$10$xn3LI/...` is checked by the encoder registered as `bcrypt`. **A hash without a prefix does not use the default encoder:** `matches()` throws `IllegalArgumentException`, and the login fails. If your table has old hashes without a prefix, add the prefix with an `UPDATE`, or call `setDefaultPasswordEncoderForMatches(new BCryptPasswordEncoder())`.

You do not need to build this map by hand. This method already registers the algorithms, with bcrypt as the default:

```java
PasswordEncoder passwordEncoder = PasswordEncoderFactories.createDelegatingPasswordEncoder();
```

This lets you change the algorithm without asking everyone for a new password: new hashes use the new default, and the old ones keep working because of their prefix.

### Time of each algorithm, and the bcrypt limit

Average of three calls to `encode()` on my machine. Measure on your server, because it is the one that attends the logins:

| Encoder | Time |
|---|---|
| bcrypt 10 (default) | 60 ms |
| bcrypt 12 | 239 ms |
| bcrypt 14 | 963 ms |
| scrypt, `defaultsForSpringSecurity_v5_8()` | 102 ms |
| Argon2, `defaultsForSpringSecurity_v5_8()` | 28 ms |

Each step in bcrypt doubles the time. The time alone does not say which is safer: scrypt and Argon2 also use a lot of memory, which makes the attack with graphics cards more expensive.

**bcrypt only accepts 72 bytes.** `encode()` with 73 letters threw `IllegalArgumentException`. Limit the size on the registration form, and count bytes, because an accented letter takes two. In `matches()`, a password with 73 letters was accepted against the hash of its first 72.

## Trade-offs

- **`NoOpPasswordEncoder` and `StandardPasswordEncoder` exist purely for backward
  compatibility with old code/data** — Spring Security's own docs are explicit that
  neither should appear in a new implementation; `StandardPasswordEncoder`'s SHA-256
  is no longer considered strong enough on its own (it lacks the built-in salt and
  tunable cost of bcrypt/scrypt/PBKDF2).
- **bcrypt vs. scrypt vs. PBKDF2 is a hardware-resistance trade-off, not a "pick the
  newest" choice.** scrypt's memory-hardness raises the cost of GPU/ASIC cracking
  more than bcrypt does, at the cost of being more complex to tune correctly (five
  parameters vs. bcrypt's one); PBKDF2 remains the pragmatic choice specifically
  when FIPS compliance is a hard requirement, independent of which algorithm is
  "best."
- **Every adaptive algorithm should be tuned to cost roughly one second per
  verification on your own hardware** — too cheap and brute-forcing becomes
  practical; too expensive and login latency (and server load under login bursts)
  suffers.
- **Book vs. today:** the book (2020) presents bcrypt/scrypt/PBKDF2 as Spring
  Security's three modern options and doesn't emphasize `Argon2PasswordEncoder` —
  it existed already (added in Spring Security 5.3) but wasn't the headline choice
  at the time of writing. Current Spring Security documentation now recommends
  Argon2 more prominently, as it's the Password Hashing Competition's winning
  algorithm; Spring Security 7.0 additionally introduced a parallel family of
  Password4j-backed encoders (`Argon2Password4jPasswordEncoder`,
  `BcryptPassword4jPasswordEncoder`, and others) as an alternative implementation
  of the same algorithms.

## Lab

In this lab you get the `UserRegistry` class with empty methods. Your job is to register users storing only the **encoded** password and authenticate them later without ever comparing the raw one. The core idea is to feel why `matches()` is the only correct way to check credentials: `BCryptPasswordEncoder` embeds a random salt, so the same password produces a different hash on every `encode()`.

**The scenario**

An in-memory registry of users and passwords, built on top of any `PasswordEncoder`.

- `UserRegistry`: takes a `PasswordEncoder` in the constructor and keeps a `Map<String, String>` from username to encoded password. It has `register`, `authenticate`, `encodedPasswordOf` and the static factory `usingDelegatingEncoder()`.
- `UserRegistryTest`: uses `BCryptPasswordEncoder` and proves, among other things, that two `encode()` calls on the same password are never equal and that both still pass `matches()`.

**What you will do, step by step**

1. **Register (TODO-00).** In `register`, encode `rawPassword` with `passwordEncoder.encode(...)` and store the result in the map, never the raw password.
2. **Authenticate (TODO-01 to TODO-03).** In `authenticate`, look up the user's encoded password. If the user was never registered, return `false`. Otherwise return `passwordEncoder.matches(rawPassword, encodedPassword)`. Do not use `==` or `.equals()` against the encoded value: with a random salt, that would reject a correct password almost every time.
3. **Look up (TODO-04).** In `encodedPasswordOf`, return the encoded password wrapped in an `Optional`, or `Optional.empty()` when the user does not exist.

**How you know you are done**

`mvn test` is green. You should be able to explain why the test that registers "alice" twice sees two different encoded values and `authenticate` still returns `true`.

**Optional challenges**

- **TODO-05:** implement `usingDelegatingEncoder()` with `PasswordEncoderFactories.createDelegatingPasswordEncoder()`. Values now carry the `{bcrypt}` prefix, which lets the application support several algorithms at once. The test marked optional covers it.

**Prerequisites:** basic Spring Framework and the difference between a raw password and a stored credential.

**How to run it:** clone the repository, go into `spring-concepts/spring-security-password-encoding` and run `mvn test`. The tests fail with `UnsupportedOperationException` until you resolve the `UserRegistry` TODOs.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 4, "Dealing with passwords", section 4.1, "Understanding the PasswordEncoder contract", p. 86-96 — doc
- [Spring Security Reference — Password Storage](https://docs.spring.io/spring-security/reference/features/authentication/password-storage.html) — doc
- [Spring Security API — DelegatingPasswordEncoder](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/crypto/password/DelegatingPasswordEncoder.html) — doc
- [Spring Security API — PasswordEncoderFactories](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/crypto/factory/PasswordEncoderFactories.html) — doc
