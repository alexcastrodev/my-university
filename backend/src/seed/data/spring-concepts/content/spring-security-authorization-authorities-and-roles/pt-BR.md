---
version: 1.2
updatedAt: 2026-12-24
title: Autorização no Spring Security: Authorities e Roles
summary: Papéis e permissões no Spring Security: o prefixo ROLE_ que causa 403, a hierarquia e quando usar cada um.
---
## Objective

Para o Spring Security, um papel (role) e uma permissão são a mesma coisa: um texto guardado com o usuário. A única diferença é um prefixo, `ROLE_`, que alguns métodos acrescentam sozinhos. Misturá-los nega acesso a quem deveria ter. Esta lição mostra as quatro combinações e quando usar cada tipo.

## Use Cases

- Entender um 403 inesperado de um administrador.
- Escolher entre papéis e permissões.
- Fazer o administrador poder tudo o que um gerente pode.

## Deep Dive

Rodei tudo com Spring Boot 4.2 e Spring Security 7.2.

### Dois jeitos de guardar

```java
User.withUsername("bia").password(hash).roles("ADMIN").build();            // guarda ROLE_ADMIN
User.withUsername("leo").password(hash).authorities("orders:read").build(); // guarda orders:read
```

O `.roles("ADMIN")` acrescenta `ROLE_`. O `.authorities(...)` guarda exatamente o que você escreveu.

### Dois jeitos de perguntar

| O usuário tem | A regra pede | Resultado |
|---|---|---|
| `ROLE_ADMIN` | `hasRole("ADMIN")` | passa |
| `ROLE_ADMIN` | `hasAuthority("ROLE_ADMIN")` | passa |
| `ROLE_ADMIN` | `hasAuthority("ADMIN")` | **403** |
| `ADMIN` | `hasRole("ADMIN")` | **403** |

O último é comum quando os papéis vêm de um banco ou de um token, sem o prefixo. E `hasRole("ROLE_ADMIN")` nem inicia:

```text
ROLE_ADMIN should not start with ROLE_ since ROLE_ is automatically prepended when using hasRole.
```

Para descobrir o motivo de um 403, imprima o que o usuário tem de verdade: `authentication.getAuthorities()`.

### Papel ou permissão?

| | Papel | Permissão |
|---|---|---|
| Diz | quem a pessoa é | o que ela pode fazer |
| Exemplo | `ADMIN` | `orders:read` |
| Muda no código | quando um papel ganha um poder | nunca: só a lista do papel muda |

```java
.requestMatchers("/admin/**").hasRole("ADMIN")
.requestMatchers(HttpMethod.GET, "/orders/**").hasAuthority("orders:read")
.requestMatchers("/reports/**").hasAnyRole("ADMIN", "MANAGER")
```

Comece com papéis, se são dois ou três. Quando alguém pedir "um gerente que não pode apagar", passe para permissões: o código pede `orders:delete`, e o banco diz quais papéis têm isso.

### Um papel dentro de outro

Para não escrever `hasAnyRole("ADMIN", "MANAGER", "USER")` em todo lugar:

```java
@Bean
static RoleHierarchy roleHierarchy() {
    return RoleHierarchyImpl.withDefaultRolePrefix()
        .role("ADMIN").implies("MANAGER")
        .role("MANAGER").implies("USER")
        .build();
}
```

Agora `hasRole("USER")` também aceita quem é `ADMIN`. Vale para as rotas e, com o bean declarado, também para as anotações nos métodos.

### Mudanças não valem na hora

As permissões são carregadas no login e ficam na sessão ou no token. Se você tira o papel de alguém, a pessoa continua com ele até a sessão acabar ou o token vencer. Para casos urgentes, encerre as sessões do usuário.

### Negar tudo

O `denyAll()` serve para fechar o fim da lista, `anyRequest().denyAll()`, ou para desligar uma rota por um tempo.

## Trade-offs

- **Um papel não diz de quem é o dado.** `hasRole("USER")` deixa qualquer usuário ver o pedido de outro. Confira o dono no método.
- **Muitas permissões são difíceis de administrar.** Agrupe em papéis, e dê papéis às pessoas.
- **Use constantes ou um enum para os nomes.** `order:read` e `orders:read` compilam do mesmo jeito.

## Lab

Neste lab você recebe duas classes com métodos vazios e quatro testes que formam uma pequena tabela de combinações. Seu trabalho é conceder privilégios de admin de formas diferentes e checar acesso com `hasRole` e `hasAuthority`. A ideia central é a assimetria do prefixo `ROLE_`: `hasRole("ADMIN")` procura a authority `"ROLE_ADMIN"`, enquanto `hasAuthority("ADMIN")` procura o texto literal `"ADMIN"`, e confundir os dois nega acesso em silêncio.

**O cenário**

Usuários com o "mesmo" privilégio de admin escrito de jeitos diferentes, e verificações de autorização sem filtro de servlet nem requisição web.

- `AuthorityGrantor`: constrói `UserDetails` com `grantAdminRole`, `grantAdminAuthorityWithoutRolePrefix` e `grantAdminRoleUsingRolesBuilder`, todos ainda lançando `UnsupportedOperationException`.
- `AccessChecks`: tem `isGrantedByRole` e `isGrantedByAuthority`, que avaliam as authorities de um usuário com `AuthorityAuthorizationManager`.
- `AuthorityGrantorTest` e `AccessChecksTest`: conferem as authorities concedidas e as quatro combinações de conceder e checar.

**O que você vai fazer, passo a passo**

1. **Conceder com o prefixo (TODO-00).** Em `grantAdminRole`, monte o usuário com `User.withUsername(...).password(...).authorities("ROLE_ADMIN").build()`. É exatamente a string que `hasRole("ADMIN")` procura.
2. **Conceder sem o prefixo (TODO-01).** Em `grantAdminAuthorityWithoutRolePrefix`, use `.authorities("ADMIN")`. É o erro comum: satisfaz `hasAuthority("ADMIN")`, mas não `hasRole("ADMIN")`.
3. **Checar por role (TODO-02).** Em `isGrantedByRole`, crie um `UsernamePasswordAuthenticationToken(user, null, user.getAuthorities())` e avalie com `AuthorityAuthorizationManager.hasRole(role).authorize(...).isGranted()`.
4. **Checar por authority (TODO-03).** Em `isGrantedByAuthority`, faça o mesmo com `AuthorityAuthorizationManager.hasAuthority(authority)`, que compara o texto literal sem prefixo.

**Como saber que terminou**

`mvn test` fica verde. Você deve conseguir preencher de cabeça a tabela das quatro combinações (conceder `ROLE_ADMIN` ou `ADMIN`, checar com role ou com authority) e explicar quais passam e por quê.

**Desafios opcionais**

- **TODO-04:** implemente `grantAdminRoleUsingRolesBuilder` com `.roles("ADMIN")`, que adiciona o `ROLE_` sozinho. Passar um valor já prefixado aqui lança exceção na construção.

**Pré-requisitos:** Spring Framework básico e `UserDetails`/`GrantedAuthority` (veja o lab de user management).

**Como rodar:** clone o repositório, entre em `spring-concepts/spring-security-authorization-authorities-and-roles` e rode `mvn test`. Os testes falham com `UnsupportedOperationException` até você resolver os TODOs das duas classes.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 7, "Configuring authorization: Restricting access", section 7.1, p. 153-171 — doc
- [Spring Security Reference — Authorize HttpServletRequests](https://docs.spring.io/spring-security/reference/servlet/authorization/authorize-http-requests.html) — doc
- [Spring Security API — WebExpressionAuthorizationManager](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/web/access/expression/WebExpressionAuthorizationManager.html) — doc
- [Spring Security 5.8 Migration Guide — Authorization Migrations](https://web.archive.org/web/20240301043726/https://docs.spring.io/spring-security/reference/5.8/migration/servlet/authorization.html) — doc
