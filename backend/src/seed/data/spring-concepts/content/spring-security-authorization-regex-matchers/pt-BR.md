---
version: 1.2
updatedAt: 2026-12-24
title: Autorização no Spring Security — Regex Matchers como Último Recurso
summary: Por que uma regra com regex deixa uma rota aberta quando alguém põe um parâmetro no endereço, e o que usar no lugar.
---
## Objective

Uma regra com expressão regular protegia `/item/5`. Colocando `?x=1` no fim, qualquer um entrava sem login. Esta lição mostra por quê, como escrever sem o buraco, e por que você quase nunca precisa de uma regex em regras de acesso.

## Use Cases

- Revisar uma regra com `regexMatcher` em um projeto que já existe.
- Aceitar só números, ou uma lista de valores, em um endereço.
- Substituir o `regexMatchers`, que não existe mais.

## Deep Dive

Rodei tudo com Spring Boot 4.2 e Spring Security 7.2, fazendo pedidos HTTP a um servidor real.

### O buraco

```java
import static org.springframework.security.web.util.matcher.RegexRequestMatcher.regexMatcher;

.requestMatchers(regexMatcher("/item/\\d+")).authenticated()
```

Com o resto aberto (`anyRequest().permitAll()`):

| Pedido sem login | Resposta |
|---|---|
| `/item/5` | 401 |
| `/item/5?x=1` | **200, aberto** |

A comparação é feita com o endereço **incluindo o que vem depois do `?`**, e a expressão precisa combinar com tudo. `/item/5?x=1` não combina com `/item/\d+`, a regra é ignorada, e o pedido vai para a próxima. O controller não se importa com o parâmetro a mais e responde normalmente.

### Sem o buraco

O melhor jeito é não usar regex. Uma variável no padrão pode ter uma condição, e o `?` não participa:

```java
.requestMatchers("/item/{id:\\d+}").authenticated()
```

Também serve para uma lista: `/{lang:pt|en}/news`.

Se for mesmo necessária, aceite os parâmetros de forma explícita:

```java
.requestMatchers(regexMatcher("/item/\\d+(\\?.*)?")).authenticated()
```

### Duas defesas que valem para qualquer erro

1. **Feche o final:** `anyRequest().authenticated()`, ou `denyAll()`. Uma regex que não combina então nega, em vez de abrir.
2. **Use a regex para permitir, e não para proibir.** Se a expressão que permite está errada, alguém reclama. Se a que proíbe está errada, ninguém diz nada.

### Validar não é autorizar

Uma regra de acesso responde "quem pode?". Se o `id` precisa ter 8 dígitos, isso é validação, e o lugar dela é no controller, com uma resposta 400:

```java
@GetMapping("/item/{id}")
Item one(@PathVariable @Pattern(regexp = "\\d{8}") String id) { ... }
```

### Quando ainda faz sentido

Quando a condição junta vários pedaços do endereço, ou parâmetros depois do `?`, e não dá para mudar os endereços. Deixe um comentário com exemplos do que passa e do que não passa, e transforme cada um em um teste, com e sem parâmetros.

## Trade-offs

- **Uma expressão complicada pode ser lenta** com um endereço feito para isso. Evite repetição dentro de repetição, como `(a+)+`.
- **É difícil de revisar.** Duas pessoas leem a mesma regex e entendem coisas diferentes.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 8, "Configuring authorization: Applying restrictions", section 8.4, "Selecting requests for authorization using regex matchers", p. 190-194 — doc
- [Spring Security Reference — Authorize HttpServletRequests (Matching Using Regular Expressions)](https://docs.spring.io/spring-security/reference/servlet/authorization/authorize-http-requests.html#match-by-regex) — doc
- [Spring Security API — RegexRequestMatcher](https://docs.spring.io/spring-security/reference/api/java/org/springframework/security/web/util/matcher/RegexRequestMatcher.html) — doc
- [Spring Security 5.8 Migration Guide — Authorization Migrations](https://web.archive.org/web/20240301043726/https://docs.spring.io/spring-security/reference/5.8/migration/servlet/authorization.html) — doc
- [Spring Security Reference — Web Migrations for 7.0 (AntPathRequestMatcher/MvcRequestMatcher removed, PathPatternRequestMatcher)](https://docs.spring.io/spring-security/reference/6.5/migration-7/web.html) — doc
