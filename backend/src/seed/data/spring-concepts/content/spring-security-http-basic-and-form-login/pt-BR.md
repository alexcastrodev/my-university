---
version: 1.1
updatedAt: 2026-12-24
title: Spring Security: Autenticação HTTP Basic e Login por Formulário
summary: Como httpBasic() e formLogin() configuram os dois métodos de autenticação nativos do Spring Security, como AuthenticationEntryPoint/AuthenticationSuccessHandler/AuthenticationFailureHandler customizam o comportamento de falha e de sucesso, e como os dois métodos podem conviver na mesma aplicação.
---
## Objective

HTTP Basic e login por formulário são as duas formas nativas do Spring Security
de coletar um username e uma senha de um client. HTTP Basic é o mecanismo mais
simples possível — as credenciais viajam em todo request, num header — o que o
torna excelente para demos, provas de conceito e chamadas machine-to-machine,
mas uma péssima escolha para qualquer coisa com UI voltada a um browser. O
login por formulário troca essa simplicidade pelo que uma aplicação web pequena
realmente precisa: uma página de login de verdade, uma sessão que lembra o
usuário autenticado entre requests, e um fluxo de logout — tudo autoconfigurado
com uma única chamada de método, e depois customizável em camadas conforme
requisitos reais aparecem.

## Use Cases

- Proteger uma aplicação web pequena de ponta a ponta: um visitante não
  autenticado é redirecionado para um formulário de login e, após um login bem
  sucedido, é enviado de volta para a página que originalmente tentou acessar.
- Retornar uma resposta de erro customizada (um header específico, um status
  HTTP diferente, um request ID para tracing) em vez do comportamento padrão do
  Spring Security quando a autenticação falha, tanto para HTTP Basic quanto
  para login por formulário.
- Redirecionar usuários diferentes para páginas diferentes após um login bem
  sucedido, com base nas suas authorities concedidas.
- Suportar os dois métodos de autenticação na mesma aplicação ao mesmo tempo —
  HTTP Basic para clients de API/tooling usando `curl`, login por formulário
  para usuários de browser — com uma única configuração de segurança.

## Deep Dive

### HTTP Basic: configuração mínima, depois um realm e entry point customizados

A forma mínima de exigir autenticação HTTP Basic é uma única chamada:

```java
@Configuration
public class ProjectConfig {

    @Bean
    SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http.httpBasic(Customizer.withDefaults());
        http.authorizeHttpRequests(requests -> requests.anyRequest().authenticated());
        return http.build();
    }
}
```

`httpBasic()` também aceita um `Customizer<HttpBasicConfigurer<HttpSecurity>>`,
que é como detalhes mais finos — como o nome do realm devolvido no header
`WWW-Authenticate` numa requisição que falha — são configurados:

```java
@Bean
SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
    http.httpBasic(c -> {
        c.realmName("OTHER");
    });

    http.authorizeHttpRequests(requests -> requests.anyRequest().authenticated());
    return http.build();
}
```

Um `curl -v` contra um endpoint protegido sem credenciais agora mostra
`WWW-Authenticate: Basic realm="OTHER"` — mas somente numa resposta
`401 Unauthorized`; um `200 OK` bem sucedido nunca carrega esse header.

### Customizando uma falha de autenticação: AuthenticationEntryPoint

Além do nome do realm, um corpo de resposta ou conjunto de headers totalmente
customizado numa falha de autenticação precisa de um `AuthenticationEntryPoint`.
Seu método `commence()` recebe o request, a response, e a `AuthenticationException`
que disparou a falha:

```java
public class CustomEntryPoint implements AuthenticationEntryPoint {

    @Override
    public void commence(
        HttpServletRequest httpServletRequest,
        HttpServletResponse httpServletResponse,
        AuthenticationException e)
            throws IOException, ServletException {

        httpServletResponse.addHeader("message", "Luke, I am your father!");
        httpServletResponse.sendError(HttpStatus.UNAUTHORIZED.value());
    }
}
```

Registrado junto com o nome do realm:

```java
@Bean
SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
    http.httpBasic(c -> {
        c.realmName("OTHER");
        c.authenticationEntryPoint(new CustomEntryPoint());
    });

    http.authorizeHttpRequests(requests -> requests.anyRequest().authenticated());
    return http.build();
}
```

O `ExceptionTranslationFilter` o chama quando alguém sem login pede uma página protegida.

**Com o seu próprio entry point, `realmName` não tem efeito.** No meu teste, o cabeçalho `WWW-Authenticate` sumiu, e sem ele o navegador não abre a janela de senha. Se você precisa dos dois, acrescente o cabeçalho no `commence()`.

### Login por formulário: uma página de login autoconfigurada, sem escrever HTML

Trocar `httpBasic()` por `formLogin()` já é suficiente para ter uma página de
login funcional, gerenciamento de sessão e um endpoint de logout, sem nenhum
HTML escrito pela aplicação:

```java
@Configuration
public class ProjectConfig {

    @Bean
    SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http.formLogin(Customizer.withDefaults());
        http.authorizeHttpRequests(requests -> requests.anyRequest().authenticated());
        return http.build();
    }
}
```

Sem um `UserDetailsService` registrado, as credenciais padrão
`user`/UUID-gerado (as mesmas introduzidas em capítulos anteriores) fazem login
nesse formulário exatamente como fariam no HTTP Basic. Uma página protegida
ainda precisa de um `@Controller` normal (não um `@RestController`) retornando
um nome de view, para que a resposta seja HTML renderizável em vez de um corpo
JSON:

```java
@Controller
public class HelloController {

    @GetMapping("/home")
    public String home() {
        return "home.html";
    }
}
```

Uma visita não autenticada a `/home` é redirecionada primeiro para o
formulário de login; após um login bem sucedido, o Spring Security manda o
browser de volta para `/home` — a página originalmente pedida — em vez de uma
página de destino fixa.

### Redirecionando após o login: defaultSuccessUrl e as duas interfaces de handler

`formLogin()` retorna um `FormLoginConfigurer<HttpSecurity>`, cujo
`defaultSuccessUrl()` fixa o destino pós-login independentemente de qual
página disparou o redirect de login:

```java
@Bean
SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
    http.formLogin(form -> form.defaultSuccessUrl("/home", true));

    http.authorizeHttpRequests(requests -> requests.anyRequest().authenticated());
    return http.build();
}
```

Para lógica que depende de *quem* fez login — redirects diferentes por
authority concedida, por exemplo — `AuthenticationSuccessHandler` dá controle
total sobre a resposta:

```java
@Component
public class CustomAuthenticationSuccessHandler
    implements AuthenticationSuccessHandler {

    @Override
    public void onAuthenticationSuccess(
        HttpServletRequest httpServletRequest,
        HttpServletResponse httpServletResponse,
        Authentication authentication)
            throws IOException {

        var authorities = authentication.getAuthorities();

        var auth = authorities.stream()
            .filter(a -> a.getAuthority().equals("read"))
            .findFirst();

        if (auth.isPresent()) {
            httpServletResponse.sendRedirect("/home");
        } else {
            httpServletResponse.sendRedirect("/error");
        }
    }
}
```

Sua imagem espelhada, `AuthenticationFailureHandler`, faz o equivalente para um
login que falhou — aqui, carimbando um header de timestamp em cada tentativa
falhada:

```java
@Component
public class CustomAuthenticationFailureHandler
    implements AuthenticationFailureHandler {

    @Override
    public void onAuthenticationFailure(
        HttpServletRequest httpServletRequest,
        HttpServletResponse httpServletResponse,
        AuthenticationException e) throws IOException {

        httpServletResponse.setHeader("failed", LocalDateTime.now().toString());
        httpServletResponse.sendRedirect("/login?error");
    }
}
```

**O seu handler precisa terminar a resposta.** Sem a linha com `sendRedirect`, uma senha errada respondeu 200 com uma página vazia, porque o seu handler substitui o padrão, que fazia o redirecionamento.

Os dois são registrados no `FormLoginConfigurer`:

```java
@Bean
SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
    http.formLogin(form -> form
        .successHandler(authenticationSuccessHandler)
        .failureHandler(authenticationFailureHandler));

    http.authorizeHttpRequests(requests -> requests.anyRequest().authenticated());
    return http.build();
}
```

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Spring Security

    B->>S: GET /home (unauthenticated)
    S-->>B: 302 redirect to /login
    B->>S: GET /login
    S-->>B: login form
    B->>S: POST /login (username, password)
    alt success
        S->>S: AuthenticationSuccessHandler
        S-->>B: redirect to /home (originally requested)
    else failure
        S->>S: AuthenticationFailureHandler
        S-->>B: redirect back to /login?error
    end
```

### Rodando os dois métodos juntos

Só com `formLogin()`, o HTTP Basic não funciona: uma requisição com usuário e senha certos no cabeçalho `Authorization` foi redirecionada para a página de login (`302`). Ligue os dois:

```java
@Bean
SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
    http.formLogin(form -> form
        .successHandler(authenticationSuccessHandler)
        .failureHandler(authenticationFailureHandler));
    http.httpBasic(Customizer.withDefaults());

    http.authorizeHttpRequests(requests -> requests.anyRequest().authenticated());
    return http.build();
}
```

Com os dois, o Spring Security olha a requisição sem login: com `Accept: text/html`, ele redireciona para o formulário, e as outras recebem um 401.

## Trade-offs

- **HTTP Basic envia credenciais em todo request, num header decodificado com
  nada além de Base64** — ótimo sobre TLS para clients scriptados/de API que já
  gerenciam credenciais com segurança, uma péssima escolha para qualquer coisa
  que um humano digite num browser, já que não há sessão, não há logout e não
  há página de login para construir confiança ou adicionar fatores extras.
- **Login por formulário troca a ausência de estado do HTTP Basic por uma
  sessão no servidor** — o livro é explícito que isso serve para uma aplicação
  pequena, não uma que precise de escalabilidade horizontal, já que uma sessão
  no servidor amarra um usuário a qualquer node que a segure (ou exige um
  session store compartilhado para resolver isso). O livro aponta para OAuth 2
  (seus capítulos 12-15) como a resposta para esse caso.
- **Livro vs. hoje.** O livro estende `WebSecurityConfigurerAdapter` e liga as chamadas com `.and()`. O Spring Security 7 não tem nenhum dos dois, nem `httpBasic()` e `formLogin()` sem argumento. Os exemplos acima já usam a forma atual, com um bean `SecurityFilterChain` e lambdas.

## Lab

Neste lab você recebe uma `SecurityConfig` com três métodos vazios e um endpoint protegido pronto. Seu trabalho é montar a segurança para aceitar **HTTP Basic e form login ao mesmo tempo**. A ideia central é que configurar só um dos dois não apenas "falta uma feature": pode silenciar um comportamento que você achava que continuava funcionando.

**O cenário**

Toda requisição exige autenticação, com um único usuário `alice` / `password`.

- `SecurityConfig`: expõe um `PasswordEncoder`, um `UserDetailsService` e o `SecurityFilterChain`. Os três lançam `UnsupportedOperationException`.
- `GreetingController`: `GET /hello` devolve `"Hello, " + authentication.getName()`.
- `SecurityConfigTest`: monta um `MockMvc` com `springSecurity()` e testa seis situações: desafio Basic 401, redirecionamento do navegador para `/login`, Basic bem-sucedido, Basic com senha errada, login por formulário com sessão, e login por formulário com senha errada indo para `/login?error`.

**O que você vai fazer, passo a passo**

1. **Codificador de senha (TODO-00).** Devolva um `BCryptPasswordEncoder` em `passwordEncoder()`.
2. **Usuário em memória (TODO-01).** Em `userDetailsService`, devolva um `InMemoryUserDetailsManager` com o usuário `alice`, authority `ROLE_USER` e a senha `password` codificada com o `passwordEncoder` recebido, usando `User.withUsername(...)`.
3. **Exigir autenticação (TODO-02).** No `securityFilterChain`, use `authorizeHttpRequests` com `anyRequest().authenticated()`.
4. **Ligar os dois mecanismos (TODO-03).** Habilite `.formLogin(Customizer.withDefaults())` **e** `.httpBasic(Customizer.withDefaults())` na mesma cadeia. Com os dois, o Spring Security escolhe o desafio pela requisição: uma chamada de API recebe 401 com `WWW-Authenticate: Basic`, e uma requisição com `Accept: text/html` é redirecionada para `/login`.
5. **Desligar o CSRF (TODO-04).** Use `.csrf(AbstractHttpConfigurer::disable)`, porque o lab simula um cliente de API, não um formulário de navegador com token.
6. **Fechar a cadeia (TODO-05).** Devolva `http.build()`.

**Como saber que terminou**

`mvn test` fica verde. Você deve conseguir explicar a diferença entre Basic (credenciais a cada requisição, sem sessão) e form login (autentica uma vez e usa a sessão), e o que aconteceria se você removesse o `httpBasic()`.

**Pré-requisitos:** Spring Framework básico, `SecurityFilterChain` e `HttpSecurity` (veja o lab de user management) e noções de `MockMvc`.

**Como rodar:** clone o repositório, entre em `spring-concepts/spring-security-http-basic-and-form-login` e rode `mvn test`. Os testes falham enquanto os métodos de `SecurityConfig` lançarem `UnsupportedOperationException`; os comentários `TODO` dizem o que fazer em cada um.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 5, "Implementing authentication", section 5.3, p. 125-133 — doc
- [Spring Security Reference — Basic Authentication](https://docs.spring.io/spring-security/reference/servlet/authentication/passwords/basic.html) — doc
- [Spring Security Reference — Form Login](https://docs.spring.io/spring-security/reference/servlet/authentication/passwords/form.html) — doc
- [Spring Security Reference — Configuration Migrations (Spring Security 7, .and() removal, mandatory Customizer)](https://docs.spring.io/spring-security/reference/6.5/migration-7/configuration.html) — doc
