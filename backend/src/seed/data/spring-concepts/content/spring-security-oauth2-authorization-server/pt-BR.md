---
version: 1.1
updatedAt: 2026-12-24
title: "Implementando um Authorization Server OAuth2: do Spring Security OAuth ao Spring Authorization Server"
summary: Construindo o componente que emite access tokens. O livro faz isso com o @EnableAuthorizationServer e o ClientDetailsService do projeto Spring Security OAuth, hoje arquivado, que chegou ao fim da vida em 2022 e foi substituído pelo Spring Authorization Server independente (beans RegisteredClient/RegisteredClientRepository/AuthorizationServerSettings), que por sua vez foi reincorporado ao Spring Security a partir do Spring Security 7.0. Dos quatro grant types do livro, só authorization code e client credentials sobrevivem diretamente no projeto moderno: password não é suportado de forma alguma (nunca foi implementado e está depreciado no OAuth 2.1) e o suporte a refresh token é automático em vez de configurado à parte.
---
## Objective

Entender como *construir* o componente que emite access tokens — o
authorization server OAuth 2 — e como o mesmo servidor atende vários grant
types puramente através de client registration. O livro faz isso com uma
única annotation (`@EnableAuthorizationServer`) mais um
`ClientDetailsService`, que é a ilustração mais clara possível do design; é
também a peça de código mais desatualizada de todo o livro, porque o
projeto ao qual essa annotation pertence, **Spring Security OAuth**, chegou
ao fim de vida e foi arquivado, e construir um authorization server hoje
significa beans `RegisteredClient`/`RegisteredClientRepository` do
**Spring Authorization Server** — que, a partir do Spring Security 7.0, foi
por sua vez reincorporado ao próprio Spring Security. Este conceito cobre
os dois: o modelo do livro como mapa conceitual, e a API atual como aquilo
que você de fato escreveria.

## Use Cases

- Levantar um authorization server interno porque o sistema precisa emitir
  seus próprios tokens em vez de delegar a GitHub/Okta/Keycloak — a imagem
  espelhada do lado client em `spring-security-oauth2-client-and-sso`.
- Decidir, por aplicação client, quais grant types aquele client pode usar —
  o authorization server não precisa de código por grant, só de registro por
  client.
- Migrar uma base de código `@EnableAuthorizationServer` real (ainda existem
  muitas) para o Spring Authorization Server, e descobrir no meio da
  migração que o password grant do qual ela dependia deliberadamente não
  está implementado.
- Entender no que um resource server está de fato confiando: os tokens
  validados em `spring-security-oauth2-resource-server-approaches` e
  `spring-security-jwt-signing-symmetric-and-asymmetric` são os tokens que
  este servidor emite.

## Deep Dive

### Onde o authorization server se encaixa

Só o authorization server conhece as senhas dos usuários e os segredos dos clients. Só ele emite tokens.

```mermaid
flowchart LR
    User(["Usuário"])
    Client["Aplicação client"]
    AS["Authorization server"]
    RS["Resource server"]
    User -->|"faz login"| AS
    Client -->|"client_id + secret + code"| AS
    AS -->|"access token"| Client
    Client -->|"Bearer token"| RS
    RS -.->|"busca a chave pública"| AS
```

### O menor servidor que funciona

No Spring Boot 4, acrescente `spring-boot-starter-security-oauth2-authorization-server`. Nenhuma classe Java é necessária:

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

As propriedades criam a página de login, os endpoints, uma chave de assinatura e o client. O segredo precisa de um prefixo que diz como foi guardado, como `{bcrypt}`. Sem o prefixo, a aplicação inicia, mas **o primeiro pedido de token lança** `there is no default password encoder configured`.

### Authorization code: o usuário faz login no servidor

1. O client manda o usuário para `/oauth2/authorize`, com o `code_challenge` do PKCE.
2. O usuário faz login na página do authorization server.
3. O servidor volta para a `redirect_uri` registrada com um código.
4. O client troca o código por um token em `/oauth2/token`.

O código só funciona uma vez. A lição de fundamentos do OAuth 2 mostra as respostas para um código repetido, um `code_verifier` errado e uma `redirect_uri` diferente.

### Client credentials: sem usuário

Registre um client separado com `client_credentials`:

```bash
curl -u service:secret -d "grant_type=client_credentials&scope=info" https://auth.example.com/oauth2/token
```

O token tem o nome do client em `sub`, porque não há usuário. Ele não tem refresh token: o client pede outro.

### O que você perde quando o servidor reinicia

Por padrão, tudo fica na memória. Reiniciei o servidor e usei o refresh token de antes:

| Configuração | Refresh token depois de reiniciar | Chave de assinatura |
|---|---|---|
| padrão | 400 `invalid_grant` | uma nova |
| chave lida de um arquivo PEM | 400 `invalid_grant` | a mesma |
| clients e autorizações no banco | 200 | depende da chave |

Com o padrão, cada deploy desconecta todos os usuários. Com duas cópias do servidor, cada uma teria a sua chave e os seus códigos. **Em produção, use o banco e uma chave fixa.** A lição de assinatura de JWT mostra como ler a chave de um arquivo.

### A configuração com banco de dados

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

O JAR do Spring Security traz os scripts das tabelas:

- `org/springframework/security/oauth2/server/authorization/client/oauth2-registered-client-schema.sql`
- `org/springframework/security/oauth2/server/authorization/oauth2-authorization-schema.sql`

Se você mostra a tela de consentimento, use também `oauth2-authorization-consent-schema.sql` e um bean `JdbcOAuth2AuthorizationConsentService`.

Registrando um client:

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

### Um client para cada aplicação

- **Não compartilhe um client entre aplicações.** Se um segredo vazar, todas ficam em risco, e o log não mostra quem usou.
- **Não coloque `client_credentials` e `authorization_code` no mesmo client.** Testei: o client recebeu um token com o scope `read` sem nenhum usuário. Um endpoint que confere só o scope mostraria os dados de um usuário para esse token.

### Livro vs. hoje

O projeto do livro, o Spring Security OAuth, acabou em 1º de junho de 2022. O substituto, o Spring Authorization Server, passou a fazer parte do Spring Security na versão 7.

| Livro | Hoje |
|---|---|
| `spring-cloud-starter-oauth2` | `spring-boot-starter-security-oauth2-authorization-server` |
| `@EnableAuthorizationServer` | `http.oauth2AuthorizationServer(...)` |
| `ClientDetails` | `RegisteredClient` |
| `ClientDetailsService` | `RegisteredClientRepository` |
| `JdbcClientDetailsService` | `JdbcRegisteredClientRepository` |
| token como UUID, em um `TokenStore` | JWT assinado, e `OAuth2AuthorizationService` |
| `/oauth/authorize`, `/oauth/token` | `/oauth2/authorize`, `/oauth2/token` |
| grant `password` | não existe: 400 `unsupported_grant_type` |

## Trade-offs

- **"Grant type é só client registration" é o melhor insight do livro e
  sobrevive à reescrita.** Nas duas APIs o servidor não contém código por
  grant — você habilita um grant listando-o num client. É por isso que o
  capítulo consegue cobrir quatro grant types em vinte páginas, e por que o
  builder moderno `RegisteredClient` se lê tão similarmente apesar de não
  compartilhar nenhum tipo com o antigo.
- **Um nome de grant errado não dá erro ao iniciar.** Registrei `hocus_pocus` nas propriedades, e o servidor iniciou. O erro só aparece quando alguém pede: 400 `unsupported_grant_type`. Em Java, use as constantes de `AuthorizationGrantType`.
- **Armazenamento de client em memória é um auxílio de estudo nas duas
  eras.** `InMemoryClientDetailsService` e `InMemoryRegisteredClientRepository`
  são ambos documentados como apenas-para-desenvolvimento/testes; as
  variantes JDBC (`JdbcClientDetailsService`, `JdbcRegisteredClientRepository`)
  são a resposta do mundo real, e a moderna precisa ter seu schema
  instalado e os secrets de client codificados com `PasswordEncoder` (o
  prefixo `{noop}` nos exemplos acima é um atalho de demo deliberado, não
  um padrão).
- **Tokens UUID opacos vs. JWT por default é uma mudança arquitetural real,
  não um detalhe.** O token UUID do livro força o resource server a
  consultar o authorization server (ou um banco de dados compartilhado) a
  cada request — daí as três estratégias de validação do capítulo 14. Um
  JWT assinado e autocontido permite que o resource server valide offline
  contra o JWK set, o que é mais rápido e desacoplado mas torna a revogação
  genuinamente difícil. Nenhum dos defaults é universalmente certo — o
  default de hoje só escolheu o outro lado.
- **Compartilhar um registro de client entre aplicações, ou entre grants de
  consentimento de usuário e grants só-de-máquina, é um defeito de
  segurança.** Registro por aplicação compra auditoria individual,
  isolamento de raio de explosão num secret vazado, e separação de scope.
  Adicionar `client_credentials` ao lado de `authorization_code` no mesmo
  scope dá ao client acesso em nível de usuário sem nenhum usuário
  presente.
- **Construir seu próprio authorization server é um compromisso maior do
  que a contagem de páginas do capítulo sugere** — e o time do Spring disse
  isso em voz alta em 2019 quando primeiro recusou apoiá-lo. Um identity
  provider hospedado ou pronto (Keycloak, Auth0, Okta, Entra ID) é a
  escolha default; o Spring Authorization Server merece seu lugar quando
  você precisa de controle total do token, da UX de consentimento, ou do
  deployment, ou quando custos de licenciamento/hospedagem dominam.
- **Não comece um projeto com a versão 1.5 do Spring Authorization Server.** Ela é a última como projeto separado. As novas vêm com o Spring Security.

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
