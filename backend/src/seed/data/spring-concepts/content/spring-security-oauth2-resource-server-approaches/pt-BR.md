---
version: 1.1
updatedAt: 2026-12-24
title: "OAuth 2 Resource Server: Checagem Remota, Blackboarding e Validação Local"
summary: O resource server precisa validar um bearer token que não emitiu e que (com tokens UUID opacos) não consegue ler, o que leva a exatamente três estratégias: chamar o endpoint check_token do authorization server a cada requisição, fazer blackboarding com um banco compartilhado via JdbcTokenStore, ou verificar uma assinatura localmente, com trade-offs de latência por requisição, acoplamento de disponibilidade e atraso de revogação. Hoje a API do livro (@EnableResourceServer, ResourceServerConfigurerAdapter, TokenStore) está em fim de vida: a checagem remota virou introspecção RFC 7662 configurada com oauth2ResourceServer(...).opaqueToken() (ou três propriedades spring.security.oauth2.resourceserver.opaquetoken.*), a validação local é .jwt() com um NimbusJwtDecoder que busca o JWK set de forma preguiçosa para não acoplar a inicialização ao IdP, e o blackboarding não tem sucessor oficial: o JdbcTokenStore nunca foi portado (issue #9381 fechada como duplicada) e sobrevive só como um OpaqueTokenIntrospector customizado, mais útil para cachear respostas de introspecção do que para compartilhar um schema entre os dois servidores.
---
## Objective

Entender o último componente do quebra-cabeça OAuth 2: o **resource
server**, a aplicação que guarda os dados do usuário e precisa decidir se
honra um access token que ela *não emitiu e não consegue inspecionar
sozinha*. Essa única restrição — "alguém me entregou uma string opaca, ela é
real, e a quem pertence?" — gera exatamente três respostas, e o livro
percorre duas delas: perguntar ao authorization server a cada request
(**checagem remota de token**), ou compartilhar um datastore com o
authorization server (**blackboarding**). A terceira, validar uma assinatura
criptográfica localmente sem nenhum round-trip, é trabalho do capítulo 15
(veja `spring-security-jwt-signing-symmetric-and-asymmetric`). Hoje a
primeira abordagem é padronizada como **OAuth 2.0 Token Introspection (RFC
7662)** e configurada com `.opaqueToken(...)`; a terceira é `.jwt(...)`; e
blackboarding sobrevive só como um `OpaqueTokenIntrospector` custom, nunca
como o `TokenStore` do livro.

## Use Cases

- Proteger uma API REST com `Authorization: Bearer ...` quando os tokens vêm
  de um authorization server que você mesmo roda
  (`spring-security-oauth2-authorization-server`) ou de um IdP terceiro
  (Keycloak, Auth0, Okta, Entra ID).
- Escolher uma estratégia de validação sob uma restrição real: "precisamos
  conseguir revogar um token em segundos" empurra para introspection; "a API
  precisa sobreviver ao IdP estando fora do ar" empurra para validação de
  assinatura.
- Migrar um serviço `@EnableResourceServer` /
  `ResourceServerConfigurerAdapter` existente para fora do projeto Spring
  Security OAuth, que está em fim de vida.
- Decidir se a tabela de tokens compartilhada que sua equipe herdou (o
  padrão de blackboarding) deveria ser mantida, substituída por
  introspection, ou substituída por JWTs.
- Ler a identidade e os scopes do token dentro de um controller —
  `JwtAuthenticationToken` / `BearerTokenAuthentication`, authorities com
  prefixo `SCOPE_` — em vez de re-parsear headers.

## Deep Dive

### O único problema difícil do resource server

O resource server recebe um token e precisa de duas respostas: **ele é válido?** e **o que ele permite?** Hoje há duas formas de saber:

```mermaid
flowchart LR
    Client["Client"]
    RS["Resource server"]
    AS["Authorization server"]
    Client -->|"Bearer token"| RS
    RS -->|"introspecção: pergunta em toda requisição"| AS
    RS -.->|"JWT: busca a chave pública e guarda"| AS
```

### Conferir um JWT localmente

O token tem os dados e uma assinatura. O resource server busca a chave pública uma vez e confere a assinatura sozinho:

```java
@Bean
SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
    http.authorizeHttpRequests(requests -> requests
            .requestMatchers("/hello").hasAuthority("SCOPE_read")
            .anyRequest().authenticated())
        .oauth2ResourceServer(oauth2 -> oauth2.jwt(Customizer.withDefaults()));
    return http.build();
}
```

```properties
spring.security.oauth2.resourceserver.jwt.issuer-uri=https://auth.example.com
```

Cada scope vira uma authority com o prefixo `SCOPE_`.

### Perguntar ao authorization server: introspecção

O resource server manda o token para o authorization server, que responde se ele ainda é válido. O padrão é a RFC 7662. Funciona com qualquer formato, inclusive um token opaco, que é só um texto aleatório:

```java
.oauth2ResourceServer(oauth2 -> oauth2.opaqueToken(Customizer.withDefaults()))
```

```properties
spring.security.oauth2.resourceserver.opaquetoken.introspection-uri=https://auth.example.com/oauth2/introspect
spring.security.oauth2.resourceserver.opaquetoken.client-id=orders-api
spring.security.oauth2.resourceserver.opaquetoken.client-secret=${INTROSPECTION_SECRET}
```

A resposta:

```json
{
  "active": true,
  "sub": "app",
  "scope": "read",
  "client_id": "app",
  "exp": 1798080543
}
```

O resource server também é um client, com id e segredo próprios. Sem eles, o endpoint respondeu 401. Isso é bom: um endpoint aberto deixaria qualquer pessoa testar tokens roubados.

### As duas formas, comparadas

Testei as duas com Spring Boot 4.2 e Spring Security 7.2, com os servidores na mesma máquina. A terceira coluna guarda cada resposta na memória por 10 segundos:

| | JWT | Introspecção | Introspecção com cache |
|---|---|---|---|
| Tempo por requisição (mediana) | 0,25 ms | 57 ms | 0,14 ms |
| Logo depois de revogar o token | **ainda aceito** | 401 | ainda aceito, por até 10 s |
| Authorization server fora do ar, token já usado | aceito | **401** | aceito, por até 10 s |
| Authorization server fora do ar, primeira requisição | erro | erro | erro |
| Inicia com o authorization server fora do ar | sim | sim | sim |
| Aceita um token opaco | não | sim | sim |

**Dos 57 ms, 55 não são da rede.** Em cada chamada, o authorization server confere o segredo do resource server com BCrypt, que é lento de propósito. Sem o hash, a mediana foi 1,8 ms. Isso também usa a CPU do authorization server em toda requisição da sua API.

### Um cache para a introspecção

Aqui com Caffeine. Um erro não é guardado, então um token inválido é perguntado de novo:

```java
@Bean
OpaqueTokenIntrospector introspector(
        @Value("${spring.security.oauth2.resourceserver.opaquetoken.introspection-uri}") String uri,
        @Value("${spring.security.oauth2.resourceserver.opaquetoken.client-id}") String id,
        @Value("${spring.security.oauth2.resourceserver.opaquetoken.client-secret}") String secret) {

    OpaqueTokenIntrospector remote = SpringOpaqueTokenIntrospector
        .withIntrospectionUri(uri).clientId(id).clientSecret(secret).build();

    Cache<String, OAuth2AuthenticatedPrincipal> cache = Caffeine.newBuilder()
        .maximumSize(10_000)
        .expireAfterWrite(Duration.ofSeconds(10))
        .build();

    return token -> cache.get(token, remote::introspect);
}
```

O tempo do cache é quanto um token revogado ainda funciona. Escolha pensando nisso.

### Quando o authorization server está fora do ar, a resposta pode enganar

Com introspecção, a falha é um erro do servidor, e a resposta deveria ser 500. No meu teste foi **401**. O motivo: o Spring Boot manda o erro para `/error`, e esse endereço também exigia login. O client então acha que o token é ruim, e desconecta o usuário.

Libere a página de erro, e a resposta vira 500:

```java
@Bean
@Order(0)
SecurityFilterChain errorPage(HttpSecurity http) throws Exception {
    http.securityMatcher("/error")
        .authorizeHttpRequests(requests -> requests.anyRequest().permitAll());
    return http.build();
}
```

### Livro vs. hoje

- **O `@EnableResourceServer` não existe mais.** Ele era do Spring Security OAuth, que acabou em 2022. Use `oauth2ResourceServer(...)`.
- **O `/oauth/check_token` virou `/oauth2/introspect`.**
- **O banco compartilhado não tem substituto.** O livro o chama de blackboarding: os dois servidores leem a mesma tabela de tokens, com `JdbcTokenStore`. O Spring Security não tem essa classe. Se você a encontrar em um sistema antigo, mude para JWT ou para introspecção com cache.

## Trade-offs

- **O JWT é rápido, mas você não consegue cancelá-lo.** Um token revogado funciona até vencer. Use tempos curtos, como 5 a 15 minutos.
- **A introspecção cancela na hora, mas depende do outro servidor.** Se ele cair, a sua API cai junto. Um cache de poucos segundos reduz o tempo e a dependência.
- **Se os tokens são opacos, não há escolha.** Só a introspecção consegue lê-los.
- **Para a maioria das APIs, comece com JWT.** Use introspecção onde um token revogado não pode funcionar nem por alguns minutos, como em pagamentos.

## Documentation Links

- [Spring Security in Action (Manning, 2020) — Chapter 14, "OAuth 2: Implementing the resource server", sections 14.1-14.4, p. 341-359](https://www.manning.com/books/spring-security-in-action) — doc
- [Spring Security Reference — OAuth 2.0 Resource Server (overview: JWT vs Opaque Tokens)](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/index.html) — doc
- [Spring Security Reference — OAuth 2.0 Resource Server: Opaque Token (RFC 7662 introspection)](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/opaque-token.html) — doc
- [Spring Security Reference — OAuth 2.0 Resource Server: JWT](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html) — doc
- [Spring Security API — OpaqueTokenIntrospector ("query a backing store of tokens, for example a distributed cache")](https://docs.spring.io/spring-security/reference/api/java/org/springframework/security/oauth2/server/resource/introspection/OpaqueTokenIntrospector.html) — doc
- [Spring Security API — SpringOpaqueTokenIntrospector](https://docs.spring.io/spring-security/reference/api/java/org/springframework/security/oauth2/server/resource/introspection/SpringOpaqueTokenIntrospector.html) — doc
- [Spring Authorization Server Reference — Protocol Endpoints (OAuth2 Token Introspection Endpoint, default paths)](https://docs.spring.io/spring-authorization-server/reference/protocol-endpoints.html) — doc
- [Spring Authorization Server Reference — Core Model / Components (OAuth2AuthorizationService, JdbcOAuth2AuthorizationService)](https://docs.spring.io/spring-authorization-server/reference/core-model-components.html) — doc
- [GitHub Wiki — OAuth 2.0 Migration Guide (@EnableResourceServer to oauth2ResourceServer)](https://github.com/spring-projects/spring-security/wiki/OAuth-2.0-Migration-Guide) — doc
- [GitHub — spring-security issue #9381, "Introduce JdbcTokenStore" (closed as duplicate; never ported)](https://github.com/spring-projects/spring-security/issues/9381) — doc
- [Spring Boot Reference — Spring Security (spring-boot-starter-oauth2-resource-server auto-configuration)](https://docs.spring.io/spring-boot/reference/web/spring-security.html) — doc
- [RFC 7662 — OAuth 2.0 Token Introspection](https://datatracker.ietf.org/doc/html/rfc7662) — doc
