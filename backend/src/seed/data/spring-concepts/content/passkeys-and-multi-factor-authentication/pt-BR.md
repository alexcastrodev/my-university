---
version: 1.0
updatedAt: 2026-12-23
title: "Passkeys e autenticação com múltiplos fatores"
summary: "Login sem senha com webAuthn() e exigência de dois fatores no Spring Security 7, testados com um autenticador emulado: um login assinado em uma origem falsa e uma resposta repetida são recusados com 401, e uma operação sensível pede a senha de novo sem derrubar a sessão."
---
## Objective

Uma senha é um segredo que o usuário digita, e o que se digita pode ser digitado no site errado. Uma **passkey** é um par de chaves: a privada fica no dispositivo, a pública vai para o servidor, e o navegador só assina para o domínio em que a chave foi criada.

O Spring Security tem passkeys em `webAuthn()` e, desde a versão 7, uma forma de exigir **mais de um fator** na aplicação inteira ou em uma única operação.

Este concept liga os dois e testa o que importa: um login de uma origem falsa, uma resposta repetida e uma operação que pede a senha de novo. As saídas vêm do Spring Boot 4.2.1 com o Spring Security 7.2.1, com um autenticador emulado.

## Use Cases

- **Login sem senha**, com a digital, o rosto ou o PIN do dispositivo.
- **Exigir dois fatores** de quem ainda usa senha.
- **Confirmar de novo antes de algo sensível**: uma transferência, uma troca de e-mail.

## Deep Dive

### Ligando as passkeys

```xml
<dependency>
  <groupId>org.springframework.security</groupId>
  <artifactId>spring-security-webauthn</artifactId>
</dependency>
```

```java
@Bean
SecurityFilterChain security(HttpSecurity http) throws Exception {
    return http
        .authorizeHttpRequests(a -> a.anyRequest().authenticated())
        .formLogin(Customizer.withDefaults())
        .webAuthn(w -> w
            .rpName("My Shop")
            .rpId("shop.example")
            .allowedOrigins("https://shop.example"))
        .build();
}
```

`rpId` é o domínio ao qual as chaves pertencem. Escolha com cuidado: mudá-lo depois invalida todas as passkeys registradas.

### O que trafega

O registro exige um usuário que já entrou. O servidor manda as opções, e o dispositivo cria o par:

```json
{"challenge": "wNWLetj-...", "rp": {"id": "localhost", "name": "Shop"},
 "authenticatorSelection": {"residentKey": "required", "userVerification": "preferred"}, ...}
```

No login, as opções vêm com `allowCredentials` vazio: o servidor não pergunta quem é o usuário, e o dispositivo oferece as chaves que tem para aquele domínio. A resposta é uma assinatura sobre o **challenge** e a **origem**.

### Três logins

| Tentativa | Resultado |
|---|---|
| origem certa, challenge novo | `200`, autoridades `[FACTOR_WEBAUTHN, ROLE_USER]` |
| assinado em `http://localhost.evil.com:8080` | `401` |
| a resposta certa, enviada de novo em outra sessão | `401` |

A segunda é phishing. A terceira é alguém que capturou o tráfego. Nenhuma depende de o usuário perceber algo, e essa é a diferença para um código digitado em uma página. Em um navegador real, a segunda nem chega ao servidor: a chave não é oferecida a outro domínio.

### Onde as chaves ficam

Por padrão, **em memória**: uma reinicialização apaga todas as passkeys. Em produção, declare os dois repositórios JDBC:

```java
@Bean
PublicKeyCredentialUserEntityRepository passkeyUsers(JdbcOperations jdbc) {
    return new JdbcPublicKeyCredentialUserEntityRepository(jdbc);
}

@Bean
UserCredentialRepository passkeys(JdbcOperations jdbc) {
    return new JdbcUserCredentialRepository(jdbc);
}
```

A chave pública não é um segredo. Quem roubar essa tabela não consegue entrar com ela.

### Exigindo dois fatores

Cada forma de login dá a própria autoridade: `FACTOR_PASSWORD`, `FACTOR_OTT` (um link ou código de uso único), `FACTOR_WEBAUTHN`. Uma anotação exige mais de uma em todas as regras:

```java
@Configuration
@EnableMultiFactorAuthentication(authorities = {
    FactorGrantedAuthority.PASSWORD_AUTHORITY,
    FactorGrantedAuthority.OTT_AUTHORITY
})
class MfaConfig { }
```

| Etapa | `GET /me` |
|---|---|
| só a senha | `302 /login?factor.type=ott&factor.reason=missing` |
| senha e código | `200`, `[FACTOR_OTT, FACTOR_PASSWORD, ROLE_USER]` |

O Spring Security sabe qual fator falta e manda o usuário para o lugar certo.

### Pedir de novo antes de algo sensível

O fator guarda quando foi obtido. Uma regra pode exigir que ele seja recente:

```java
var recentPassword = AuthorizationManagerFactories.multiFactor()
    .requireFactor(f -> f.passwordAuthority().validDuration(Duration.ofMinutes(5)))
    .build();

http.authorizeHttpRequests(a -> a
    .requestMatchers("/transfer").access(recentPassword.authenticated())
    .anyRequest().authenticated());
```

Com um limite de 3 segundos, para o teste:

```
/transfer logo depois:       200
/transfer depois de 3,5 s:   302 /login?factor.type=password&factor.reason=expired
/me no mesmo momento:        200
```

A sessão continua válida. Só a operação sensível pede a senha de novo, e uma sessão roubada vale menos.

### A recuperação faz parte do login

O usuário perde o celular. Se o caminho de volta é um e-mail com um link, a segurança da conta é a do e-mail, por melhor que seja a passkey. O mesmo vale para uma página de login que mantém a senha como alternativa: Ulqinaku e outros mostraram, em 2021, que atacantes conseguem levar o usuário ao método mais fraco.

- Incentive o registro de **duas** passkeys, em dispositivos diferentes.
- Avise por outro canal quando uma chave for adicionada ou removida.
- Depois que a maioria tiver uma passkey, deixe o usuário desligar a senha.

## Trade-offs

- **Uma passkey já são dois fatores em muitos casos.** O dispositivo (o que você tem) e a digital ou o PIN (o que você é ou sabe). Mas `userVerification` é `preferred`, então um dispositivo sem isso é aceito. Quem precisa de garantia tem de conferir esse indicador.
- **Sincronizada ou presa ao dispositivo.** As sincronizadas pela Apple, pelo Google ou por um gerenciador de senhas não se perdem com o celular, e são tão protegidas quanto aquela conta. Chaves físicas não sincronizam, e exigem uma reserva.
- **Exige HTTPS e um domínio estável.** `localhost` é a exceção para desenvolvimento.
- **Nenhum esquema é melhor em tudo.** Bonneau e outros compararam dezenas de alternativas às senhas, em 2012, e nenhuma manteve todos os benefícios delas. A senha perde em segurança e ganha em não precisar de nada.

## Documentation Links

- [The Quest to Replace Passwords (Bonneau, Herley, van Oorschot e Stajano, IEEE S&P 2012)](https://doi.org/10.1109/sp.2012.44) - paper
- [Is Real-time Phishing Eliminated with FIDO? (Ulqinaku, Assal, Abdou, Chiasson e Capkun, USENIX Security 2021)](https://doi.org/10.3929/ethz-b-000521513) - paper
- [Spring Security Reference: Passkeys](https://docs.spring.io/spring-security/reference/servlet/authentication/passkeys.html) - doc
- [Spring Security Reference: Multi-Factor Authentication](https://docs.spring.io/spring-security/reference/servlet/authentication/mfa.html) - doc
- [Web Authentication Level 3, W3C](https://www.w3.org/TR/webauthn-3/) - doc
