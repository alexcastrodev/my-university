---
version: 1.2
updatedAt: 2026-12-24
title: Spring Security: Selecionando Requests com Matcher Methods
summary: A ordem das regras do Spring Security, o pedido HEAD que contorna uma regra para GET e o 404 que vira 401.
---
## Objective

As regras do Spring Security são lidas de cima para baixo, e a **primeira que combina decide**. Uma linha no lugar errado abriu `/admin` para todos no meu teste, sem nenhum aviso. Esta lição mostra a ordem, uma regra por método que o `HEAD` contorna, e por que um erro simples pode aparecer como 401.

## Use Cases

- Escrever as regras de acesso de uma API.
- Descobrir por que uma rota protegida está aberta.
- Entender um 401 que deveria ser 404 ou 500.

## Deep Dive

Rodei tudo com Spring Boot 4.2 e Spring Security 7.2, fazendo pedidos HTTP a um servidor real.

### A ordem

```java
http.authorizeHttpRequests(auth -> auth
    .requestMatchers("/admin/health").permitAll()      // a específica primeiro
    .requestMatchers("/admin/**").hasRole("ADMIN")
    .requestMatchers(HttpMethod.POST, "/orders").hasAuthority("orders:write")
    .anyRequest().authenticated());                    // sempre a última
```

Escrevi ao contrário, com a geral em cima:

```java
.requestMatchers("/**").permitAll()
.requestMatchers("/admin").hasRole("ADMIN")   // nunca é lida
```

`GET /admin` sem login respondeu **200**. A aplicação iniciou sem erro. O Spring só reclama quando o `anyRequest()` vem antes de outra: `Can't configure requestMatchers after anyRequest`.

### Uma regra por método deixa o `HEAD` de fora

```java
.requestMatchers(HttpMethod.GET, "/secret").authenticated()
.anyRequest().permitAll()
```

| Pedido sem login | Resposta |
|---|---|
| `GET /secret` | 401 |
| `HEAD /secret` | **200, e o método foi executado** |

O Spring atende o `HEAD` com o mesmo método do `GET`. O corpo não vai, mas os cabeçalhos vão, e tudo o que o método faz acontece. Proteja o endereço sem dizer o método, e só então diga o que é mais livre:

```java
.requestMatchers(HttpMethod.GET, "/articles/**").permitAll()
.requestMatchers("/articles/**").hasRole("EDITOR")
```

### E se nenhuma regra combina?

Sem o `anyRequest()`, um endereço sem regra foi **negado**: 401 sem login, e 403 com login. É um padrão seguro, mas escreva a última linha mesmo assim, para quem lê.

### 401 ou 403?

| | Significado |
|---|---|
| 401 | não sei quem você é |
| 403 | sei quem você é, e você não pode |

Uma surpresa: enviar uma **senha errada** a uma rota `permitAll()` dá 401. A senha é conferida antes das regras. Se uma página pública falha só para alguns usuários, olhe o cabeçalho que eles enviam.

### Por que um 404 virou 401?

Em uma rota pública, chamei um endereço que não existe, e outro com uma exceção. Os dois responderam **401**. Quando há um erro, o servidor faz um pedido interno a `/error`, que também passa pelas regras, e ele estava protegido. Com esta linha, voltaram a ser 404 e 500:

```java
.dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
```

Ela libera só o pedido interno, e não quem digita `/error`.

### Condições no endereço

`{id:\d+}` só aceita números, e uma variável pode entrar na regra:

```java
.requestMatchers("/users/{name}").access((auth, ctx) -> new AuthorizationDecision(
    auth.get().getName().equals(ctx.getVariables().get("name"))))
```

A `ana` chegou a `/users/ana` e recebeu 403 em `/users/bia`.

## Trade-offs

- **Poucas regras largas são mais seguras** que uma por endereço. Divida por prefixo: `/admin/**`, `/api/**`.
- **Teste sem login também.** Um teste só com um administrador não percebe uma porta aberta.
- **Para regras sobre o dado,** use segurança no método (veja `spring-security-method-security-preauthorization-and-postauthorization`).

## Lab

Neste lab você recebe um `SecurityConfig` vazio (cada método lança `UnsupportedOperationException`) e uma pequena API de admin já pronta. O seu trabalho é escrever as regras de autorização na ordem certa. A ideia central é sentir na prática que as regras de `requestMatchers()` são avaliadas na ordem em que foram declaradas e a primeira que casa vence: um matcher amplo declarado antes de um mais específico engole o específico sem nenhum aviso.

**O cenário**

Uma API de admin com três endpoints protegidos por papéis diferentes, testada com `MockMvc` e HTTP Basic.

- `AdminController`: expõe `GET /admin/dashboard`, `GET /admin/health` e `GET /reports`.
- `SecurityConfig`: o que você implementa. Precisa de um `PasswordEncoder`, de um `UserDetailsService` em memória e do `SecurityFilterChain`.
- `SecurityConfigTest`: verifica 200, 401 e 403 para cada combinação de usuário e rota.
- `MatcherShadowingDemonstrationTest`: monta a sua própria configuração, deliberadamente na ordem errada (`/admin/**` antes de `/admin/health`), e afirma que `/admin/health` devolve 401. Ele é independente do seu código e já passa desde o início: serve para você ver o bug antes de evitá-lo.

**O que você vai fazer, passo a passo**

1. **Fornecer o encoder e os usuários (TODO-00 e TODO-01).** Retorne um `BCryptPasswordEncoder` e um `InMemoryUserDetailsManager` com `admin/admin123` (`ROLE_ADMIN`), `manager/manager123` (`ROLE_MANAGER`) e `user/user123` (`ROLE_USER`), montados com `User.withUsername(...).password(passwordEncoder.encode(...)).authorities(...)`.
2. **Declarar a regra estreita primeiro (TODO-02).** Dentro de `authorizeHttpRequests(...)`, coloque `/admin/health` com `permitAll()` antes de qualquer outra. É aqui que mora a lição do lab.
3. **Declarar a regra ampla logo depois (TODO-03 e TODO-04).** `/admin/**` com `hasRole("ADMIN")`, imediatamente após o TODO-02, e `/reports` com `hasRole("MANAGER")`.
4. **Fechar com um catch-all explícito (TODO-05).** `anyRequest().denyAll()`, para que todo caminho não previsto seja negado de forma visível na revisão, e não por um padrão implícito.
5. **Habilitar Basic e devolver a chain (TODO-06 e TODO-07).** Use `httpBasic(Customizer.withDefaults())`, desligue o CSRF com `csrf(AbstractHttpConfigurer::disable)` e retorne `http.build()`.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar por que `/admin/health` responde 200 sem credenciais na sua configuração e 401 na configuração quebrada, e por que mesmo assim uma senha errada em `/admin/health` ainda dá 401 (`permitAll()` pula a autorização, não a autenticação).

**Desafios opcionais**

- **TODO-08:** troque a regra de `/reports` para `hasAnyRole("MANAGER", "ADMIN")` para que admins também entrem, sem mudar a posição dela entre as regras.

**Pré-requisitos:** noções básicas de Spring Framework, `hasRole()`/`hasAuthority()` (lab de authorities e roles) e `MockMvc`.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `mvn test`. Enquanto os TODOs não forem feitos, os testes de `SecurityConfigTest` falham (o contexto nem sobe, porque os métodos lançam `UnsupportedOperationException`), e só o teste de demonstração passa.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 8, "Configuring authorization: Applying restrictions", sections 8.1-8.2, p. 172-184 — doc
- [Spring Security Reference — Authorize HttpServletRequests (requestMatchers)](https://docs.spring.io/spring-security/reference/servlet/authorization/authorize-http-requests.html) — doc
- [Spring Security 5.8 Migration Guide — Authorization Migrations](https://web.archive.org/web/20240301043726/https://docs.spring.io/spring-security/reference/5.8/migration/servlet/authorization.html) — doc
- [Spring Security API — RequestMatcher](https://docs.spring.io/spring-security/reference/api/java/org/springframework/security/web/util/matcher/RequestMatcher.html) — doc
