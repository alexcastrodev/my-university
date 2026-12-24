---
version: 1.1
updatedAt: 2026-12-24
title: "Keycloak como Authorization Server para um Resource Server Spring"
summary: Como um resource server Spring Boot se conecta ao Keycloak como um authorization server real e pronto para uso: configurar realm, client, client scope, usuários e roles no console de administração, obter um JWT no token endpoint, usar protocol mappers para adicionar claims de roles, username e audience, e validar esse JWT offline contra o endpoint JWKS do realm (seleção de chave por kid, então a rotação de chaves funciona), aplicando regras em três camadas (hasAuthority no endpoint, @PreAuthorize no service e um @Query filtrado por SpEL no repositório). O Keycloak segue muito vivo, mas todos os mecanismos do livro mudaram: o runtime WildFly foi trocado por Quarkus no Keycloak 17 (bin/kc.sh em vez de standalone.sh, e /auth saiu de todas as URLs, então o issuer agora é /realms/{realm}), o realm master é só para administração, o password grant vem desligado por padrão em clients novos desde a 26.2, o adapter keycloak-spring-boot-starter do próprio Keycloak foi depreciado e removido, e as classes do Spring Security OAuth que ele usava (@EnableResourceServer, JwkTokenStore) estão em fim de vida. Hoje toda a configuração se resume a spring-boot-starter-oauth2-resource-server mais issuer-uri/audiences, com um JwtAuthenticationConverter mapeando as claims nativas realm_access.roles e preferred_username do Keycloak em vez de remodelar o realm para caber em uma biblioteca morta.
---
## Objective

O capítulo 13 construiu um authorization server *em código*; os capítulos 14
e 15 construíram um resource server que confia nos JWTs que ele mesmo
emite. Este capítulo muda exatamente uma variável: o issuer agora é o
**Keycloak**, um identity provider real, baixável, pronto para produção, em
vez de uma classe Spring que você escreveu. Nada sobre o trabalho do
resource server muda — ele continua recebendo `Authorization: Bearer
<jwt>`, continua validando a assinatura contra um endpoint de JWK set,
continua transformando claims em objetos `GrantedAuthority`. O que muda é
*onde a configuração vive*: usuários, clients, scopes, roles e até o
formato das claims do token saem do Java e vão para um console de
administração. Este conceito é a ponta prática do arco de OAuth 2 — a
resposta para "então eu escrevo mesmo um authorization server?" geralmente
é "não, você roda um", e é isso que isso parece na prática.

## Use Cases

- Levantar um provedor OAuth 2 / OIDC local para desenvolvimento sem
  escrever uma linha de código de authorization server — realm, client,
  usuários e roles configurados numa UI.
- Apontar um resource server Spring Boot existente para um identity
  provider corporativo (Keycloak, Okta, Auth0, Entra ID) — a `issuer-uri` é
  a única coisa que meaningfully difere entre eles.
- Mapear o *próprio* modelo de role de um identity provider (realm roles e
  client roles do Keycloak) para o modelo `GrantedAuthority` do Spring, para
  que `hasAuthority(...)` e `@PreAuthorize` continuem funcionando sem
  mudanças.
- Reforçar "um usuário só toca nos próprios dados" em três camadas
  diferentes — endpoint, método de service, query de repository — em cima
  de um token que a aplicação não emitiu.
- Migrar uma aplicação para fora do `keycloak-spring-boot-starter`, que o
  Keycloak removeu.

## Deep Dive

### O cenário: três regras, duas roles

Uma API guarda os treinos dos usuários:

| Requisição | Regra | Onde a regra fica |
|---|---|---|
| `POST /workout` | cada usuário registra só os seus | serviço |
| `GET /workout` | cada usuário vê só os seus | consulta |
| `DELETE /workout/{id}` | só um admin | endereço |

```mermaid
flowchart LR
    User(["Usuário"])
    Client["fitnessapp"]
    KC["Keycloak, realm fitness"]
    RS["Spring Boot API"]
    User -->|"faz login"| KC
    KC -->|"JWT"| Client
    Client -->|"Bearer JWT"| RS
    RS -.->|"busca as chaves públicas uma vez"| KC
```

A API não chama o Keycloak em toda requisição. Ela confere a assinatura do token sozinha.

### O Keycloak configurado em um arquivo

O livro clica no console. Um arquivo é melhor, porque vai para o Git e dá o mesmo resultado em qualquer máquina. Salve como `realm/fitness.json`:

```json
{
  "realm": "fitness",
  "enabled": true,
  "roles": { "realm": [ { "name": "fitnessuser" }, { "name": "fitnessadmin" } ] },
  "clients": [ {
    "clientId": "fitnessapp",
    "publicClient": true,
    "redirectUris": [ "http://localhost:3000/*" ],
    "directAccessGrantsEnabled": true,
    "protocolMappers": [ {
      "name": "workout-api",
      "protocol": "openid-connect",
      "protocolMapper": "oidc-audience-mapper",
      "config": { "included.custom.audience": "workout-api", "access.token.claim": "true" }
    } ]
  } ],
  "users": [
    { "username": "bill", "enabled": true, "email": "bill@example.com", "firstName": "Bill", "lastName": "B",
      "credentials": [ { "type": "password", "value": "12345" } ], "realmRoles": [ "fitnessuser" ] },
    { "username": "mary", "enabled": true, "email": "mary@example.com", "firstName": "Mary", "lastName": "M",
      "credentials": [ { "type": "password", "value": "12345" } ], "realmRoles": [ "fitnessadmin" ] }
  ]
}
```

- **O realm** separa os usuários, as roles e as chaves de um sistema. Não use o `master`: ele existe para administrar os outros.
- **O client** é a aplicação que pede os tokens.
- **O mapper** põe `workout-api` na claim `aud`, que diz para quem é o token.
- **O `directAccessGrantsEnabled` e as senhas no arquivo são só para a sua máquina.** Eles permitem obter um token com `curl`. Em produção, use authorization code com PKCE.

Inicie o Keycloak:

```bash
docker run -p 8080:8080 \
  -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD=admin \
  -v ./realm:/opt/keycloak/data/import:ro \
  quay.io/keycloak/keycloak:26.8.4 start-dev --import-realm
```

### O que vem no token

```bash
curl http://localhost:8080/realms/fitness/protocol/openid-connect/token \
  -d grant_type=password -d client_id=fitnessapp -d scope=openid \
  -d username=bill -d password=12345
```

A parte importante do conteúdo, no Keycloak 26.8:

```json
{
  "iss": "http://localhost:8080/realms/fitness",
  "aud": "workout-api",
  "sub": "9982d00b-2860-438f-a7c7-e103ace64442",
  "azp": "fitnessapp",
  "scope": "openid email profile",
  "preferred_username": "bill",
  "realm_access": { "roles": ["fitnessuser"] }
}
```

O nome está em `preferred_username`, e as roles em `realm_access.roles`. O Spring não procura nenhum dos dois por padrão: ele usa `sub` como nome e só o `scope` como permissões.

### A API

A dependência é `spring-boot-starter-security-oauth2-resource-server`. Para a consulta com `authentication.name`, acrescente também `spring-security-data`.

```properties
spring.security.oauth2.resourceserver.jwt.issuer-uri=http://localhost:8080/realms/fitness
spring.security.oauth2.resourceserver.jwt.audiences=workout-api
```

Um conversor traduz o token do Keycloak para o Spring:

```java
@Configuration
@EnableMethodSecurity
public class ResourceServerConfig {

    @Bean
    SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http.authorizeHttpRequests(requests -> requests
                .requestMatchers(HttpMethod.DELETE, "/workout/**").hasRole("fitnessadmin")
                .anyRequest().authenticated())
            .oauth2ResourceServer(oauth2 -> oauth2
                .jwt(jwt -> jwt.jwtAuthenticationConverter(keycloakConverter())));
        return http.build();
    }

    private JwtAuthenticationConverter keycloakConverter() {
        var scopes = new JwtGrantedAuthoritiesConverter();
        var converter = new JwtAuthenticationConverter();
        converter.setPrincipalClaimName("preferred_username");
        converter.setJwtGrantedAuthoritiesConverter(jwt -> {
            List<GrantedAuthority> authorities = new ArrayList<>(scopes.convert(jwt));
            Map<String, List<String>> access = jwt.getClaim("realm_access");
            if (access != null) {
                access.getOrDefault("roles", List.of()).forEach(role ->
                    authorities.add(new SimpleGrantedAuthority("ROLE_" + role)));
            }
            return authorities;
        });
        return converter;
    }

    @Bean
    SecurityEvaluationContextExtension securityEvaluationContextExtension() {
        return new SecurityEvaluationContextExtension();
    }
}
```

Dois detalhes importam aqui:

- **Sem o `setPrincipalClaimName`, o nome é o `sub`,** um código como `9982d00b-...`. As regras que comparam com `bill` recusariam todo mundo.
- **O conversor substitui o padrão.** Se você devolver só as roles, as permissões `SCOPE_` somem, e toda regra sobre scopes falha.

As regras no serviço e na consulta:

```java
public interface WorkoutRepository extends JpaRepository<Workout, Integer> {

    @Query("SELECT w FROM Workout w WHERE w.user = ?#{authentication.name}")
    List<Workout> findAllByUser();
}

@Service
public class WorkoutService {

    private final WorkoutRepository repository;

    public WorkoutService(WorkoutRepository repository) {
        this.repository = repository;
    }

    @PreAuthorize("#workout.user == authentication.name")
    public void saveWorkout(Workout workout) {
        repository.save(workout);
    }
}
```

### Testando as regras

Rodei isto com Keycloak 26.8.4 e Spring Boot 4.2.1. Bill é usuário, e Mary é admin:

| Requisição | Status |
|---|---|
| Bill registra um treino para Bill | 200 |
| Bill registra um treino para Mary | 403 |
| Bill lista | 200, só os dele |
| Bill apaga | 403 |
| Mary apaga | 200 |
| token válido, mas a API espera outra audiência | 401 |

### Regras sobre scopes

Um scope diz o que a **aplicação** pode fazer. Uma role diz o que o **usuário** pode fazer. Para conferir um scope em um método:

```java
@Bean
OAuth2AuthorizationManagerFactory<?> oauth2() {
    return new DefaultOAuth2AuthorizationManagerFactory<>();
}

@PreAuthorize("@oauth2.hasScope('email')")
public String contact() { ... }
```

### Livro vs. hoje

| Livro (2020) | Hoje |
|---|---|
| `standalone.sh` | `kc.sh start-dev`, ou o container |
| `/auth/realms/...` | `/realms/...` |
| `JwkTokenStore`, `@EnableResourceServer` | `issuer-uri` |
| mappers que criam `authorities` e `user_name` | conversor no Spring |
| `#oauth2.hasScope(...)` | `@oauth2.hasScope(...)` |
| `@EnableGlobalMethodSecurity` | `@EnableMethodSecurity` |

A biblioteca do Keycloak para Spring Boot, `keycloak-spring-boot-starter`, foi descontinuada. Você não precisa dela: o Spring Security conversa com qualquer servidor OpenID Connect.

## Trade-offs

- **Rodar um identity provider vs. escrever um.** O Keycloak dá a você
  federação de usuários (LDAP, Active Directory), brokering para
  identity providers sociais/corporativos, MFA, consent, UI de admin,
  rotação de chaves e customização de token no primeiro dia — nada disso
  o servidor do capítulo 13 tinha. O custo é um serviço para desplegar,
  atualizar, fazer backup, e cujas versões principais ocasionalmente
  reescrevem sua história de deployment, como a mudança de WildFly para
  Quarkus fez. O próprio resumo do livro chega aqui: você não precisa
  necessariamente de um authorization server customizado, mas deveria
  estar pronto para stakeholders que não aceitarão um de terceiros.
- **Configuração num console é mais rápida de mudar e mais difícil de
  revisar.** Realms, clients, mappers e atribuições de role não estão no
  seu histórico do Git. Um protocol mapper deletado manualmente em
  produção remove uma claim silenciosamente, e a falha aparece como regras
  de autorização silenciosamente negando (ou, pior, permitindo) — que é
  por que setups realistas exportam a configuração do realm como JSON, ou
  a conduzem com a REST API de admin ou Terraform, em vez de clicar.
- **Adaptar o identity provider à client library vs. o contrário.** O
  livro renomeia as claims do Keycloak para `authorities`/`user_name` para
  agradar o Spring Security OAuth. Isso funciona, mas torna o realm
  específico de uma biblioteca: outro consumidor do mesmo realm agora vê
  claims duplicadas e não-padrão. Mapear do lado do Spring com um
  `JwtAuthenticationConverter` mantém o realm padrão e empurra a
  peculiaridade para um bean numa única aplicação — melhor isolamento, ao
  custo de algumas linhas a mais por serviço.
  ```java
  converter.setPrincipalClaimName("preferred_username");
  ```
- **Realm roles vs. client roles é uma decisão de arquitetura, não de
  nomenclatura.** Realm roles (`realm_access.roles`) são globais ao tenant
  e caem em todo token; client roles (`resource_access.<clientId>.roles`)
  são escopadas a uma aplicação. Realm roles são mais simples e o que o
  livro usa; client roles evitam que o vocabulário de role de um serviço
  vaze para os tokens de todos os outros, o que importa assim que você tem
  mais que um punhado de serviços.
- **Tokens de vida longa são uma conveniência de teste que vira um buraco
  em produção.** O livro aumenta a duração do token para que os tokens não
  expirem no meio do experimento e diz isso explicitamente — tokens de
  produção deveriam viver minutos. Como um JWT é validado offline contra o
  JWK set, não há checagem de revocation por request — a duração *é* a
  janela de revocation.
- **Três camadas de reforço é pedagogicamente útil e operacionalmente
  discutível.** Regras de endpoint, service e repository num único app
  demonstram a amplitude, mas também significa que um auditor precisa ler
  três arquivos para saber quem pode deletar um treino. O próprio livro
  admite que a regra de delete "would be the same" na camada de service.
  Escolha uma camada por preocupação e seja consistente; espalhar é um
  recurso didático.
- **OIDC padrão vence um adapter de fornecedor, e a última década provou
  isso.** O capítulo trata o Keycloak como "uma coisa que expõe um token
  endpoint e um JWKS endpoint", então trocar por Okta, Auth0 ou Entra ID é
  uma mudança de `issuer-uri` e um ajuste de claim-mapping. Aplicações que
  recorreram ao `keycloak-spring-boot-starter` em vez disso ganharam uma
  integração mais apertada e depois uma remoção para migrar.

## Documentation Links

- [Spring Security in Action (Manning, 2020) — Chapter 18, "Hands-on: An OAuth 2 application", sections 18.1-18.4, p. 434-466](https://www.manning.com/books/spring-security-in-action) — doc
- [Keycloak — Downloads (current version)](https://www.keycloak.org/downloads) — doc
- [Keycloak — Migrating to the Quarkus distribution (/auth context path removed, kc.sh, providers directory)](https://www.keycloak.org/migration/migrating-to-quarkus) — doc
- [Keycloak Blog — Deprecation of Keycloak adapters (Feb 2022)](https://www.keycloak.org/2022/02/adapter-deprecation) — doc
- [Keycloak Blog — Update on deprecation of Keycloak adapters (Mar 2023)](https://www.keycloak.org/2023/03/adapter-deprecation-update) — doc
- [Keycloak — Securing applications: OpenID Connect endpoints and discovery document](https://www.keycloak.org/securing-apps/oidc-layers) — doc
- [Keycloak — Server Administration Guide (realms, the master realm, clients, roles, protocol mappers)](https://www.keycloak.org/docs/latest/server_admin/index.html) — doc
- [Keycloak Blog — Keycloak 26.2.0 released (Direct Access Grant disabled by default for new clients)](https://www.keycloak.org/2025/04/keycloak-2620-released) — doc
- [Keycloak Issue #30226 — Admin UI: disable Direct Access Grant by default when creating a new client](https://github.com/keycloak/keycloak/issues/30226) — doc
- [Spring Security Reference — OAuth 2.0 Resource Server JWT (issuer-uri, audiences, JwtAuthenticationConverter, JwtGrantedAuthoritiesConverter)](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html) — doc
- [Spring Security API — JwtAuthenticationConverter (setPrincipalClaimName defaults to "sub")](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/server/resource/authentication/JwtAuthenticationConverter.html) — doc
- [Spring Security Reference — Spring Data integration (SecurityEvaluationContextExtension)](https://docs.spring.io/spring-security/reference/servlet/integrations/data.html) — doc
- [Spring Blog — Spring Security OAuth reaches End-of-Life (1 Jun 2022)](https://spring.io/blog/2022/06/01/spring-security-oauth-reaches-end-of-life/) — doc
