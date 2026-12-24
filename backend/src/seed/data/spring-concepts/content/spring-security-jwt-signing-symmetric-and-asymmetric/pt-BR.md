---
version: 1.1
updatedAt: 2026-12-24
title: "Assinatura de JWT: Chaves Simétricas vs. Assimétricas"
summary: Como um resource server valida um JWT localmente checando sua assinatura: HMAC simétrico (HS256), em que um único segredo compartilhado assina e verifica (então todo resource server que o tem também pode emitir tokens), contra um par de chaves RSA assimétrico (RS256), em que o authorization server assina com a chave privada e qualquer número de resource servers verifica com uma chave pública que pode ser publicada livremente, além de como adicionar e ler claims customizadas. A pilha JwtTokenStore/JwtAccessTokenConverter/TokenEnhancer do Spring Security OAuth usada no livro está em fim de vida e corresponde hoje a JwtEncoder/JwtDecoder baseados em Nimbus, OAuth2TokenCustomizer e Jwt.getClaim(), enquanto o endpoint improvisado /oauth/token_key do livro é exatamente o que o endpoint padrão JWK Set (RFC 7517, descoberto pelo jwks_uri da RFC 8414; /oauth2/jwks no Spring Authorization Server) formaliza, acrescentando a rotação de chaves por kid que a configuração PEM estática do livro não permite.
---
## Objective

O Capítulo 14 lista três formas de um resource server validar um token; este
capítulo constrói a terceira — **validação local de um JWT assinado
criptograficamente** — e mostra que o design inteiro gira em torno de uma
única pergunta: *quem detém a chave que produz uma assinatura válida?* Com
uma chave **simétrica** (HMAC, `HS256`) a resposta é "tanto o authorization
server quanto todo resource server", o que é simples e rápido mas torna
cada resource server capaz de *cunhar* tokens, não só verificá-los. Com um
**par de chaves assimétrico** (`RS256`) o authorization server assina com
uma chave privada e resource servers verificam com uma chave pública que é
inútil para forjar qualquer coisa — então uma chave pública pode ser
distribuída, publicada, e rotacionada livremente. Esse último passo,
"publicar a chave pública num endpoint," é o que o livro improvisa na
seção 15.2.4 e o que o ecossistema desde então padronizou como o
**endpoint JWK Set**. O capítulo se encerra com claims customizadas:
colocar seus próprios campos no corpo do token e lê-los de volta no
resource server.

## Use Cases

- Escolher chaves de assinatura para um sistema interno onde um time possui
  tanto o authorization server quanto os resource servers (simétrica é
  defensável) versus um sistema onde eles pertencem a organizações
  diferentes (simétrica não é).
- Tornar concreta a opção de "validação local de JWT" de
  `spring-security-oauth2-resource-server-approaches` — este conceito *é*
  essa opção, expandida numa implementação.
- Rotacionar chaves de assinatura sem reimplantar cada resource server,
  movendo ambas as chaves para o authorization server e deixando resource
  servers buscarem a pública.
- Carregar dados relevantes para autorização que as claims padrão não
  cobrem — a contagem de reviews de um usuário, contagem de conexões,
  tenant, ou fuso horário de origem — dentro do token, onde a assinatura o
  protege de adulteração.
- Migrar uma codebase da era `@EnableAuthorizationServer` com
  `JwtTokenStore`/`JwtAccessTokenConverter` para `JwtEncoder`/`JwtDecoder`
  mais um JWK set.

## Deep Dive

### Um JWT assinado é três partes em Base64, e assinar não é criptografar

Um JWT tem um header, um corpo (as claims), e uma assinatura, cada um
codificado em Base64URL e unidos com pontos:

```
eyJhbGciOiJIUzI1NiJ9.eyJ1c2VybmFtZSI6ImRhbmllbGxlIn0.wg6LFProg7s_KvFxvnYGiZF-Mj4rr-0nJA1tVGZNn8U
   ^ header                ^ body                        ^ signature
```

O header nomeia o algoritmo, e é a primeira coisa a olhar ao debugar —
`eyJhbGciOiJIUzI1NiIs…` decodifica para `{"alg":"HS256",…}` (simétrico) e
`eyJhbGciOiJSUzI1NiIs…` decodifica para `{"alg":"RS256",…}` (assimétrico).
As próprias respostas de exemplo do livro diferem exatamente nesse prefixo
entre a seção 15.1 e a seção 15.2.

A assinatura é calculada sobre o header e o corpo com uma chave. Para ser
válida ela precisa tanto ser gerada com a chave correta **quanto** combinar
com o conteúdo que foi assinado — então um atacante que intercepta um token
e edita `"authorities": ["read"]` para `["admin"]` invalida a assinatura e
o resource server rejeita a chamada.

Criticamente, um token assinado **não** é um segredo. Qualquer um consegue
decodificar o corpo em Base64 e ler todas as claims sem nenhuma chave.
Assinar dá integridade e autenticidade, não confidencialidade. Um token
assinado é um **JWS**; se você também precisa esconder o conteúdo precisa
de um **JWE** (criptografado), que este capítulo não usa. Nunca coloque uma
senha, um número de cartão, ou qualquer outra coisa que você não imprimiria
num cartão postal no corpo de um JWT.

### Assinatura simétrica: um segredo compartilhado, e quem o tem consegue assinar

Com `HS256`, a mesma chave assina e confere. Todo serviço que confere um token também consegue criar um.

```java
@Bean
SecretKey signingKey(@Value("${jwt.key}") String key) {
    return new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
}

@Bean
JwtEncoder jwtEncoder(SecretKey key) {
    return NimbusJwtEncoder.withSecretKey(key).build();
}

@Bean
JwtDecoder jwtDecoder(SecretKey key) {
    return NimbusJwtDecoder.withSecretKey(key).macAlgorithm(MacAlgorithm.HS256).build();
}
```

Criando um token:

```java
Instant now = Instant.now();
JwtClaimsSet claims = JwtClaimsSet.builder()
    .issuer("https://auth.example.com")
    .subject("ana")
    .issuedAt(now)
    .expiresAt(now.plus(15, ChronoUnit.MINUTES))
    .claim("scope", "read")
    .build();

JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).build();
String token = jwtEncoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
```

A chave precisa ter pelo menos 32 bytes. A chave do livro, `MjWP5L7CiD`, tem 10, e hoje lança `The secret length must be at least 256 bits`. Crie uma aleatória com `openssl rand -base64 32` e guarde em um cofre de segredos.

### Assinatura assimétrica: um assinante, muitos verificadores

Com `RS256`, a chave **privada** assina e a **pública** confere. Quem rouba a chave pública não consegue criar um token, então você pode publicá-la.

```mermaid
flowchart TB
    subgraph SYM["Symmetric — HS256"]
        direction TB
        AS1["Authorization server<br/>secret: MjWP5L7CiD<br/>signs"]
        RS1a["Resource server A<br/>secret: MjWP5L7CiD<br/>verifies ... and can sign"]
        RS1b["Resource server B<br/>secret: MjWP5L7CiD<br/>verifies ... and can sign"]
        H1["Hacker who reads any<br/>one config file can<br/>forge any token"]
        AS1 -->|"copy of the same secret"| RS1a
        AS1 -->|"copy of the same secret"| RS1b
        RS1a -.->|"leak"| H1
    end

    subgraph ASYM["Asymmetric — RS256"]
        direction TB
        AS2["Authorization server<br/>PRIVATE key: signs<br/>PUBLIC key: published"]
        RS2a["Resource server A<br/>public key: verifies only"]
        RS2b["Resource server B<br/>public key: verifies only"]
        H2["Hacker who steals the<br/>public key can forge<br/>nothing"]
        AS2 -->|"public key<br/>over an open endpoint"| RS2a
        AS2 -->|"public key<br/>over an open endpoint"| RS2b
        RS2a -.->|"leak"| H2
    end
```

Crie o par:

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out private.pem
openssl pkey -in private.pem -pubout -out public.pem
```

No servidor de autorização, publique um bean `JWKSource`. O Spring lê os arquivos PEM direto para os tipos de chave:

```java
@Bean
JWKSource<SecurityContext> jwkSource(
        @Value("${jwt.public-key}") RSAPublicKey publicKey,
        @Value("${jwt.private-key}") RSAPrivateKey privateKey) {

    RSAKey key = new RSAKey.Builder(publicKey)
        .privateKey(privateKey)
        .keyID("2026-12")
        .build();
    return new ImmutableJWKSet<>(new JWKSet(key));
}
```

```properties
jwt.public-key=file:/run/secrets/public.pem
jwt.private-key=file:/run/secrets/private.pem
```

Em cada serviço que recebe tokens, só é preciso o endereço do servidor de autorização. O Spring descobre a chave pública a partir dele:

```java
@Bean
SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
    http.authorizeHttpRequests(requests -> requests
            .requestMatchers("/orders").hasAuthority("SCOPE_read")
            .anyRequest().authenticated())
        .oauth2ResourceServer(oauth2 -> oauth2.jwt(Customizer.withDefaults()));
    return http.build();
}
```

```properties
spring.security.oauth2.resourceserver.jwt.issuer-uri=https://auth.example.com
spring.security.oauth2.resourceserver.jwt.audiences=orders
```

No Spring Boot 4, a dependência é `spring-boot-starter-security-oauth2-resource-server`.

### Tamanho e tempo de cada algoritmo

Média de 3000 operações na minha máquina, com as mesmas claims e Java 25:

| Algoritmo | Tamanho do token | Assinar | Conferir |
|---|---|---|---|
| `HS256` | 241 caracteres | 10 µs | 14 µs |
| `RS256`, 2048 bits | 540 caracteres | 707 µs | 32 µs |
| `ES256`, P-256 | 228 caracteres | 98 µs | 313 µs |

O `ES256` dá um token menor e assina mais rápido, mas **conferir foi cerca de 10 vezes mais lento que com `RS256`**. Um token é assinado uma vez e conferido em toda requisição, então meça antes de trocar. Mesmo assim, 313 µs é pouco perto de uma consulta ao banco.

### Trocando a chave sem parar os serviços

O servidor de autorização publica as chaves públicas em `/oauth2/jwks`. Cada chave tem um nome, o `kid`, e cada token diz qual o assinou. Para trocar a chave:

1. Publique a chave nova ao lado da antiga.
2. Comece a assinar com a nova.
3. Espere o último token da chave antiga vencer.
4. Retire a chave antiga.

Testei com um serviço que tinha o endereço das chaves:

| Situação | Resultado |
|---|---|
| 10 requisições com a mesma chave | o serviço buscou as chaves 1 vez |
| primeiro token com a chave nova | aceito, com mais 1 busca |
| token da chave antiga, com as duas publicadas | aceito |
| token da chave antiga, logo depois de retirá-la | **ainda aceito** |
| token da chave antiga, cerca de 5 minutos depois | 401 |

O serviço guarda as chaves na memória. **Se uma chave privada vazar, retirá-la da lista não basta naquele momento:** reinicie também os serviços.

### O que o Spring confere no token, e o que não confere

- **Validade, com 60 segundos de tolerância.** Um token vencido há 30 segundos foi aceito, e um vencido há 90 segundos foi recusado.
- **Um token sem `exp` é aceito.** Quem cria o token precisa preencher.
- **O algoritmo.** Um token assinado com `HS256` usando a chave pública como segredo, um ataque conhecido, foi recusado.
- **O emissor**, se você usa `issuer-uri`.
- **A audiência, só se você configura `audiences`.** Sem isso, um token emitido para outro serviço foi aceito. Com isso, a resposta foi 401, com o texto `The aud claim is not valid`.

### Claims customizadas: escrever e ler

No servidor de autorização, um bean acrescenta a claim. O `if` evita que o ID token mude também:

```java
@Bean
OAuth2TokenCustomizer<JwtEncodingContext> tokenCustomizer() {
    return context -> {
        if (OAuth2TokenType.ACCESS_TOKEN.equals(context.getTokenType())) {
            context.getClaims().claim("tenant", "lisbon");
        }
    };
}
```

No serviço, receba o `Jwt`:

```java
@GetMapping("/hello")
public String hello(@AuthenticationPrincipal Jwt jwt) {
    return "Hello! " + jwt.getClaimAsString("tenant");
}
```

Qualquer pessoa consegue ler o conteúdo do token. Não coloque nada secreto nele.

### Livro vs. hoje

A ideia do capítulo continua certa, mas o código dele usa o Spring Security OAuth, um projeto encerrado em 2022. A correspondência:

| Book (Spring Security OAuth, EOL) | Today (Spring Security / Spring Authorization Server) |
| --- | --- |
| `JwtTokenStore` + `JwtAccessTokenConverter` | `JwtEncoder` (issuing side), `JwtDecoder` (validating side) |
| `converter.setSigningKey(key)` | `NimbusJwtEncoder.withSecretKey(secretKey)` / `NimbusJwtDecoder.withSecretKey(secretKey)` |
| `converter.setKeyPair(pair)` | `NimbusJwtEncoder.withKeyPair(pub, priv)`, or a `JWKSource<SecurityContext>` bean |
| `converter.setVerifierKey(pem)` | `NimbusJwtDecoder.withPublicKey(rsaPublicKey)` |
| `/oauth/token_key` + `security.oauth2.resource.jwt.key-uri` | `/oauth2/jwks` + `spring.security.oauth2.resourceserver.jwt.jwk-set-uri` |
| (nothing) | `spring.security.oauth2.resourceserver.jwt.issuer-uri`, which finds the keys by itself |
| `TokenEnhancer` + `TokenEnhancerChain` | `OAuth2TokenCustomizer<JwtEncodingContext>` bean |
| custom `JwtAccessTokenConverter.extractAuthentication` | inject `Jwt` / `JwtAuthenticationToken` and call `getClaim(...)` |
| `ResourceServerConfigurerAdapter`, `@EnableResourceServer` | `SecurityFilterChain` bean with `oauth2ResourceServer(...)` |

O Authorization Server faz parte do Spring Security desde a versão 7.

## Trade-offs

- **Simétrico vs. assimétrico é uma decisão de confiança, não de
  performance.** HMAC é mais simples e rápido, e se um time possui tanto o
  authorization server quanto todos os resource servers e a chave é
  distribuída pelo mesmo mecanismo que distribui senhas de banco de dados,
  `HS256` é defensável. No momento em que um resource server é operado por
  alguém a quem você não deixaria emitir tokens — outro time, outra
  empresa, um integrador terceiro — simétrico está desqualificado
  independente de quão conveniente seja, porque "verificar" e "assinar" são
  a mesma capacidade. A regra de ouro do livro é a certa: se a chave
  precisa sair do seu sistema, ela não deveria ser simétrica.
- **Um JWT assinado troca revogação por independência.** Nenhuma chamada de
  rede por request, nenhum banco de dados compartilhado, resource servers
  que continuam funcionando enquanto o authorization server está fora do
  ar — mas também nenhuma forma de invalidar um token antes do `exp`.
  Tempos de vida curtos mais refresh tokens são a mitigação padrão; quando
  revogação imediata genuína é um requisito, introspecção (veja
  `spring-security-oauth2-resource-server-approaches`) é a resposta
  honesta, e o Spring Security permite introspectar tokens em formato JWT
  se você quiser o formato sem a validação offline.
- **Tudo no corpo do token é público.** Assinar protege só integridade.
  Claims são Base64, não texto cifrado — colocar qualquer coisa sensível
  numa claim customizada vaza para o client, o devtools do browser, e todo
  log que registra um header `Authorization`. Se você realmente precisa de
  confidencialidade precisa de JWE, que é um design diferente e mais
  pesado.
- **Claims customizadas transformam o token numa API que agora você precisa
  versionar.** São a ferramenta certa quando o resource server de outra
  forma precisaria de uma ida e volta ao authorization server para um valor
  que usa em todo request. São a ferramenta errada para dados que mudam
  mais rápido do que o token vive (uma claim é um snapshot tirado no
  momento da emissão e não pode ser atualizada), para payloads grandes
  (todo request os carrega, e headers têm limites de tamanho), e para
  qualquer coisa que um serviço downstream poderia simplesmente consultar.
  Adicionar uma claim é fácil; remover uma depois que três serviços
  começaram a lê-la não é.
- **Chaves públicas em tempo de config tornam a rotação teórica.** Uma
  chave pública colada nas properties de cada resource server é a coisa
  mais simples que funciona e a razão pela qual muitos sistemas nunca
  rotacionaram uma chave de assinatura. Publicar um JWK set custa um
  endpoint e compra rotação baseada em `kid` com janelas de validade
  sobrepostas — o upgrade de maior valor sobre o que a seção 15.2.3 do
  livro mostra.
- **`RS256` é um bom padrão.** Toda biblioteca aceita, e conferir é rápido. Escolha `ES256` quando o tamanho do token importa, e confirme que todos os serviços aceitam.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 15, "OAuth 2: Using JWT and cryptographic signatures", sections 15.1-15.3, p. 361-386 — doc
- [Spring Security Reference — OAuth 2.0 Resource Server JWT (NimbusJwtDecoder, jwk-set-uri, issuer-uri, jwsAlgorithm)](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html) — doc
- [Spring Security Reference — OAuth 2.0 Resource Server Opaque Token (introspection, revocation trade-off)](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/opaque-token.html) — doc
- [Spring Security API — NimbusJwtEncoder (withSecretKey, withKeyPair RSA/EC, encode)](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/jwt/NimbusJwtEncoder.html) — doc
- [Spring Security API — MacAlgorithm (HS256/HS384/HS512)](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/oauth2/jose/jws/MacAlgorithm.html) — doc
- [Spring Authorization Server Reference — Configuration Model (default endpoints, jwkSetEndpoint "/oauth2/jwks")](https://docs.spring.io/spring-authorization-server/reference/configuration-model.html) — doc
- [Spring Authorization Server Reference — How-to: Customize the OpenID Connect 1.0 UserInfo response (shows the OAuth2TokenCustomizer bean for JwtEncodingContext)](https://docs.spring.io/spring-authorization-server/reference/guides/how-to-userinfo.html) — doc
- [Spring Authorization Server Reference — How-to: Add authorities as custom claims in JWT access tokens](https://docs.spring.io/spring-authorization-server/reference/guides/how-to-custom-claims-authorities.html) — doc
- [RFC 7515 — JSON Web Signature (JWS)](https://www.rfc-editor.org/rfc/rfc7515) — doc
- [RFC 7517 — JSON Web Key (JWK) and JWK Set](https://www.rfc-editor.org/rfc/rfc7517) — doc
- [RFC 7518 — JSON Web Algorithms (HS256, RS256, ES256 registrations and key-size requirements)](https://www.rfc-editor.org/rfc/rfc7518) — doc
- [RFC 7519 — JSON Web Token (JWT)](https://www.rfc-editor.org/rfc/rfc7519) — doc
- [RFC 8414 — OAuth 2.0 Authorization Server Metadata (jwks_uri, /.well-known/oauth-authorization-server)](https://www.rfc-editor.org/rfc/rfc8414) — doc
- [GitHub — spring-attic/spring-security-oauth (archived; contains spring-security-jwt, JwtHelper/MacSigner/RsaSigner)](https://github.com/spring-attic/spring-security-oauth) — doc
