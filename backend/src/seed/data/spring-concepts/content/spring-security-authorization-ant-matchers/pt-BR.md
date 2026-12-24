---
version: 1.2
updatedAt: 2026-12-24
title: Autorização no Spring Security: Ant Matchers e a Pegadinha da Barra Final
summary: O que substituiu o antMatchers no Spring Security, o que * e ** cobrem de verdade e quais truques no endereço não funcionam mais.
---
## Objective

Projetos antigos protegem rotas com `antMatchers("/hello")`, e isso deixava `/hello/`, com uma barra no fim, aberta. Esse método não existe mais, e o buraco foi fechado. Mas um `*` errado ainda deixa uma rota aberta hoje. Esta lição mostra o que cada padrão cobre, testado com pedidos reais.

## Use Cases

- Atualizar uma configuração antiga com `antMatchers`.
- Conferir se um `*` ou `**` cobre o que você pensa.
- Saber se um jeito diferente de escrever o endereço escapa da regra.

## Deep Dive

Rodei tudo com Spring Boot 4.2 e Spring Security 7.2, fazendo pedidos HTTP a um servidor real.

### Hoje: `requestMatchers`

```java
http.authorizeHttpRequests(auth -> auth
    .requestMatchers("/").permitAll()
    .requestMatchers("/articles/*").permitAll()
    .requestMatchers("/admin/**").hasRole("ADMIN")
    .anyRequest().authenticated());
```

`antMatchers`, `mvcMatchers` e `regexMatchers` foram removidos no Spring Security 6. O substituto dos três é o `requestMatchers`.

### O que cada padrão cobre

Duas regras, `/one/*` e `/all/**`, exigindo login, e o resto aberto:

| Pedido sem login | Resposta |
|---|---|
| `/one/a` | 401 |
| `/one/a/b` | **200, aberto** |
| `/one` | **200, aberto** |
| `/all` | 401 |
| `/all/a/b` | 401 |

O `*` é **um** pedaço, e o `**` é qualquer quantidade, inclusive nenhum. Para proteger uma área, use `**`.

O `**` só pode ficar no começo ou no fim. `/files/**/edit` dá erro quando a aplicação inicia, e não depois:

```text
PatternParseException: {*...} or ** pattern elements should be placed at the start or end of the pattern
```

### Alguém escapa mudando o endereço?

A regra era `/hello`, com o resto aberto:

| Pedido | Resposta | Por quê |
|---|---|---|
| `/hello/` | 404 | o controller não aceita a barra no fim |
| `/Hello` | 404 | maiúsculas importam |
| `/%68ello` | 401 | é decodificado antes da comparação |
| `//hello`, `/./hello`, `/hello;x=1` | 400 | o firewall do Spring recusa |

Nenhum chegou ao método. Em versões antes do Spring 6, o primeiro chegava: o controller aceitava `/hello/`, e o `antMatchers("/hello")` não o via.

### A proteção de verdade

Não dependa de lembrar cada endereço. Termine com uma regra para tudo:

```java
.anyRequest().authenticated()
```

Com ela, esquecer uma regra faz uma página pedir login, e alguém reclama. Com `.anyRequest().permitAll()`, esquecer abre a página, e ninguém reclama.

### Ao atualizar

1. Troque `antMatchers(...)` e `mvcMatchers(...)` por `requestMatchers(...)`, e `authorizeRequests` por `authorizeHttpRequests`.
2. Procure cada `*` no fim e pergunte se deveria ser `**`.
3. Escreva um teste para cada rota protegida, sem login, esperando 401.

## Trade-offs

- **Se os seus clientes usam a barra no fim,** eles vão receber 404 ao atualizar. Redirecione com o `UrlHandlerFilter`.
- **A regra na rota não sabe de quem é o dado.** Para "só os meus pedidos", use segurança no método.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 8, "Configuring authorization: Applying restrictions", section 8.3, "Selecting requests for authorization using Ant matchers", p. 185-189 — doc
- [Spring Security Reference — Authorize HttpServletRequests (requestMatchers)](https://docs.spring.io/spring-security/reference/servlet/authorization/authorize-http-requests.html) — doc
- [Spring Security 5.8 Migration Guide — Authorization Migrations](https://web.archive.org/web/20240301043726/https://docs.spring.io/spring-security/reference/5.8/migration/servlet/authorization.html) — doc
- [Spring Security Reference — Web Migrations for 7.0 (AntPathRequestMatcher/MvcRequestMatcher removed, PathPatternRequestMatcher)](https://docs.spring.io/spring-security/reference/6.5/migration-7/web.html) — doc
- [Spring Framework Issue #28552 — Deprecate trailing slash match and change default value from true to false](https://github.com/spring-projects/spring-framework/issues/28552) — doc
