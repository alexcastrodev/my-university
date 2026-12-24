---
version: 1.2
updatedAt: 2026-12-24
title: Implementando um Client OAuth2: Single Sign-On com ClientRegistration
summary: Login com Google ou outro provedor no Spring, passo a passo, e o sair que não sai.
---
## Objective

"Entrar com o Google" custa poucas linhas no Spring. Mas, no meu teste, quem clicava em sair voltava a entrar **sem digitar a senha**. E o login não funcionava com os dois servidores em `localhost`. Esta lição segue o login passo a passo, com um provedor real, e resolve os dois.

## Use Cases

- Colocar login com Google, GitHub ou o servidor da empresa.
- Entender o erro que volta para `/login?error`.
- Fazer um sair que sai de verdade.

## Deep Dive

Rodei tudo com Spring Boot 4.2 e um Spring Authorization Server na mesma máquina.

### O caminho

```mermaid
sequenceDiagram
    participant B as Navegador
    participant A as Sua aplicação
    participant P as Provedor (Google, GitHub)
    B->>A: GET /me
    A-->>B: vá ao provedor, com um state
    B->>P: login e senha
    P-->>B: volte, com um código
    B->>A: código e state
    A->>P: troca o código por tokens
    P-->>A: ID token e access token
    A-->>B: cookie de sessão
```

A sua aplicação nunca vê a senha. Ela recebe um **código**, que serve uma vez só, e o troca por tokens direto com o provedor, fora do navegador.

### A configuração

A dependência é `spring-boot-starter-security-oauth2-client` (o nome antigo, sem `security`, ainda funciona, mas está obsoleto).

```yaml
spring:
  security:
    oauth2:
      client:
        registration:
          google:
            client-id: ${GOOGLE_CLIENT_ID}
            client-secret: ${GOOGLE_CLIENT_SECRET}
          company:
            client-id: my-app
            client-secret: ${COMPANY_SECRET}
            scope: openid,profile,email
        provider:
          company:
            issuer-uri: https://login.example.com
```

```java
@Bean
SecurityFilterChain security(HttpSecurity http) throws Exception {
    return http
        .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
        .oauth2Login(Customizer.withDefaults())
        .build();
}
```

O Spring já conhece Google, GitHub, Facebook, X e Okta. Para outro provedor, basta o `issuer-uri`: a aplicação lê os endereços dele ao iniciar. Se o provedor estiver fora do ar nesse momento, a aplicação **não inicia**.

No provedor, cadastre o endereço de volta exato: `https://seusite/login/oauth2/code/google`.

### Quem entrou?

```java
@GetMapping("/me")
String me(@AuthenticationPrincipal OidcUser user) {
    return user.getSubject();
}
```

O GitHub não usa OpenID Connect: lá, receba um `OAuth2User`, e o identificador é o atributo `id`.

Grave o usuário pelo **`sub`** junto com o provedor. Ele nunca muda. O e-mail pode mudar, pode faltar (no meu teste veio `null`, mesmo pedindo o escopo) e pode não ser verificado: juntar contas por ele deixa alguém tomar a de outra pessoa.

As permissões que chegaram foram `OIDC_USER` e `SCOPE_...`, e nenhum papel. "Quem é administrador" é decisão sua: carregue do seu banco.

### Proteções que você já tem

| | Impede |
|---|---|
| `state` | alguém terminar no seu navegador um login que começou no dele |
| `nonce` | reaproveitar um ID token antigo |
| PKCE (`code_challenge`) | usar um código roubado |

As três estavam no endereço, sem configurar nada. Com o `state` trocado, a resposta foi `/login?error`.

### Sair que não sai

Cliquei em sair e abri `/me` de novo: entrei **sem senha**. A sessão da sua aplicação acabou, mas a do provedor não, e ele devolveu um código novo na hora. Em um computador compartilhado, isso é um problema.

```java
var logout = new OidcClientInitiatedLogoutSuccessHandler(clientRegistrationRepository);
logout.setPostLogoutRedirectUri("{baseUrl}/");
http.logout(l -> l.logoutSuccessHandler(logout));
```

Agora o navegador também passa pelo provedor, e `/me` pediu a senha. O endereço de volta precisa estar cadastrado lá. Google e GitHub não oferecem esse caminho: avise o usuário, ou peça o login de novo com `prompt=login` onde for aceito.

### `/login?error` só na sua máquina

Com a aplicação em `localhost:18080` e o provedor em `localhost:19000`, o login sempre falhou. **Cookies não separam portas**: os dois usam `JSESSIONID`, e um apagou a sessão do outro, com o `state` dentro. Abra um deles por `127.0.0.1`, ou mude o nome:

```properties
server.servlet.session.cookie.name=APP_SESSION
```

## Trade-offs

- **Você depende do provedor.** Se ele cai, ninguém entra. Pense em um segundo jeito.
- **Login não é API.** Uma API que recebe tokens é um *resource server*, com outra configuração.
- **Segredos fora do código,** em variáveis de ambiente, e um cadastro por ambiente.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 12, "How does OAuth 2 work?", section 12.5, "Implementing a simple single sign-on application", p. 299-315 — doc
- [Spring Security Reference — OAuth2 Client: Core Interfaces and Classes (ClientRegistration, ClientRegistrationRepository)](https://docs.spring.io/spring-security/reference/servlet/oauth2/client/core.html) — doc
- [Spring Security Reference — OAuth2 Log In: Core Configuration](https://docs.spring.io/spring-security/reference/servlet/oauth2/login/core.html) — doc
- [Spring Security Reference — OAuth2 Log In: Advanced Configuration](https://docs.spring.io/spring-security/reference/servlet/oauth2/login/advanced.html) — doc
- [Spring Security Reference — OAuth2 Client: Authorization Grants (Authorization Code, PKCE, redirect-uri templates)](https://docs.spring.io/spring-security/reference/servlet/oauth2/client/authorization-grants.html) — doc
- [Spring Security API — ClientRegistration.Builder](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/client/registration/ClientRegistration.Builder.html) — doc
- [Spring Security API — CommonOAuth2Provider](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/config/oauth2/client/CommonOAuth2Provider.html) — doc
- [Spring Security API — OAuth2AuthenticationToken](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/client/authentication/OAuth2AuthenticationToken.html) — doc
- [Spring Security API — OidcUser](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/core/oidc/user/OidcUser.html) — doc
- [Spring Security 5.8 Migration Guide — Authorization Migrations (authorizeRequests to authorizeHttpRequests)](https://web.archive.org/web/20240301043726/https://docs.spring.io/spring-security/reference/5.8/migration/servlet/authorization.html) — doc
- [spring-security Issue #8906 — Deprecate ClientRegistration.redirectUriTemplate](https://github.com/spring-projects/spring-security/issues/8906) — doc
