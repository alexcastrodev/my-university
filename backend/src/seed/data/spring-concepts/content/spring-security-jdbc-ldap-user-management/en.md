---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`UserDetailsManager` extends `UserDetailsService` with the write side of user
management (create, update, delete, change password). Spring Security ships two
production-oriented implementations beyond the in-memory one: `JdbcUserDetailsManager`,
which manages users in a relational database over plain JDBC, and
`LdapUserDetailsManager`, which authenticates against an LDAP directory. Both plug
into the same `AuthenticationProvider` → `UserDetailsService` flow described by the
`UserDetails`/`UserDetailsService` architecture — only the storage backend changes.

## Use Cases

- An application that already has a relational database and wants Spring Security to
  read/write users without a custom repository layer or ORM mapping.
- An enterprise application that must authenticate against an existing corporate
  directory (Active Directory, OpenLDAP) instead of owning its own user store.
- Renaming or reshaping the user/authority tables to fit an existing schema, instead
  of adopting `JdbcUserDetailsManager`'s default table layout.

## Deep Dive

### The UserDetailsManager contract

```java
public interface UserDetailsManager extends UserDetailsService {
    void createUser(UserDetails user);
    void updateUser(UserDetails user);
    void deleteUser(String username);
    void changePassword(String oldPassword, String newPassword);
    boolean userExists(String username);
}
```

`InMemoryUserDetailsManager` (used for the first hands-on example in this book)
already implements this — `loadUserByUsername()` comes from `UserDetailsService`,
and `createUser()`/`deleteUser()`/etc. come from `UserDetailsManager`.

### JdbcUserDetailsManager

`JdbcUserDetailsManager` talks to the database directly via JDBC, independent of any
ORM. Wired as the `UserDetailsService` bean, it just needs a `DataSource`:

```java
@Bean
public UserDetailsService userDetailsService(DataSource dataSource) {
    return new JdbcUserDetailsManager(dataSource);
}
```

By default it expects a `users` table (`username`, `password`, `enabled`) and an
`authorities` table (`username`, `authority`) — the exact names and columns the
built-in queries target.

Spring Security brings the script for these tables in `org/springframework/security/core/userdetails/jdbc/users.ddl`, on the classpath. Copy it into your migration.

**A user without any authority cannot log in.** With the right password, the answer was 401, because `JdbcUserDetailsManager` treats this user as nonexistent.

### Overriding the default queries

When the schema doesn't match those defaults, override the two lookup queries
instead of renaming your tables:

```java
@Bean
public UserDetailsService userDetailsService(DataSource dataSource) {
    var userDetailsManager = new JdbcUserDetailsManager(dataSource);
    userDetailsManager.setUsersByUsernameQuery(
        "select username, password, enabled from users where username = ?");
    userDetailsManager.setAuthoritiesByUsernameQuery(
        "select username, authority from spring.authorities where username = ?");
    return userDetailsManager;
}
```

Each query takes the username as its single `?` parameter and must return exactly
the columns `JdbcUserDetailsManager` expects, in order.

### LdapUserDetailsManager

For directory-backed authentication, `LdapUserDetailsManager` takes a context
source pointing at the LDAP server plus mappers describing how usernames map to
directory entries:

```java
@Bean
public UserDetailsService userDetailsService() {
    var cs = new DefaultSpringSecurityContextSource(
        "ldap://127.0.0.1:33389/dc=springframework,dc=org");
    cs.afterPropertiesSet();

    var manager = new LdapUserDetailsManager(cs);
    manager.setUsernameMapper(
        new DefaultLdapUsernameToDnMapper("ou=groups", "uid"));
    manager.setGroupSearchBase("ou=groups");
    return manager;
}
```

**This class needs to read the password from the directory**, and compares it in your application. The stored password must have a prefix that Spring Security knows, such as `{noop}` or `{bcrypt}`: with plain `12345`, the login failed with 401. Many directories do not let anyone read passwords.

### Login with bind, the usual way

With *bind*, your application sends the username and password to the directory, and it answers whether they are right. No password is read:

```java
@Bean
AuthenticationManager authenticationManager(BaseLdapPathContextSource contextSource) {
    var authorities = new DefaultLdapAuthoritiesPopulator(contextSource, "ou=groups");
    authorities.setGroupSearchFilter("(uniqueMember={0})");

    var factory = new LdapBindAuthenticationManagerFactory(contextSource);
    factory.setUserDnPatterns("uid={0},ou=people");
    factory.setLdapAuthoritiesPopulator(authorities);
    return factory.createAuthenticationManager();
}
```

The default group filter is `(member={0})`. If your groups use `uniqueMember`, as in this example, the login works but comes without roles until you change the filter.

For development, Spring Boot starts an LDAP server in memory from an LDIF file. Add `spring-boot-starter-data-ldap`, `spring-security-ldap` and `com.unboundid:unboundid-ldapsdk`, and configure:

```properties
spring.ldap.base=dc=springframework,dc=org
spring.ldap.embedded.base-dn=dc=springframework,dc=org
spring.ldap.embedded.ldif=classpath:users.ldif
spring.ldap.embedded.port=33389
```

## Trade-offs

- **`JdbcUserDetailsManager`'s default schema is convenient until it isn't.** It
  saves writing a repository, but only for the exact `users`/`authorities` shape it
  expects; any deviation means overriding both queries by hand, and getting the
  column order wrong fails silently at authentication time rather than at startup.
- **LDAP only pays off when a directory already exists.** Standing up
  `LdapUserDetailsManager` for an application with no pre-existing corporate
  directory adds a protocol, a context source, and username-to-DN mapping for no
  benefit over `JdbcUserDetailsManager` — it's a fit for integrating with what's
  already there, not a default choice.
- **`NoOpPasswordEncoder` in these examples is illustrative only.** The book uses it
  to keep the JDBC/LDAP examples focused, but storing passwords in cleartext is
  never acceptable outside a demo — the next chapter's `PasswordEncoder`
  implementations (`BCryptPasswordEncoder`, etc.) are what a real configuration
  should use instead.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 3,
  "Managing users", sections 3.3.3-3.4, p. 78-85 — doc
- [Spring Security Reference — JDBC Authentication (JdbcUserDetailsManager)](https://docs.spring.io/spring-security/reference/servlet/authentication/passwords/jdbc.html) — doc
- [Spring Security Reference — LDAP Authentication (LdapUserDetailsManager)](https://docs.spring.io/spring-security/reference/servlet/authentication/passwords/ldap.html) — doc
- [Spring Boot Reference — Data Initialization (spring.sql.init.mode)](https://docs.spring.io/spring-boot/how-to/data-initialization.html) — doc
- [MySQL — Connector/J's new Maven coordinates (com.mysql:mysql-connector-j)](https://blogs.oracle.com/mysql/mysql-connectorj-has-new-maven-coordinates) — doc
