---
version: 1.2
updatedAt: 2026-12-24
title: "Method Security: Preauthorization e Postauthorization"
summary: Onde o @PreAuthorize não é conferido, por que o @PostAuthorize chega depois da gravação e como mascarar um valor.
---
## Objective

O `@PreAuthorize` protege o método, seja quem for que o chame. Mas há duas situações em que a anotação está lá e **não é conferida**: uma chamada de dentro da mesma classe, e um método `final`. Esta lição testa as duas e mostra quando o `@PostAuthorize` chega tarde demais.

## Use Cases

- Deixar cada usuário ver só os próprios dados.
- Verificar se uma anotação está protegendo de verdade.
- Devolver um valor mascarado, em vez de um erro.

## Deep Dive

Rodei tudo com Spring Boot 4.2 e Spring Security 7.2.

### Ligue e use

Sem o `@EnableMethodSecurity` em uma classe de configuração, as anotações são ignoradas sem aviso.

```java
@Service
class Orders {

    @PreAuthorize("hasAuthority('orders:delete')")
    public void delete(long id) { ... }

    @PreAuthorize("#owner == authentication.name")
    public List<Order> of(String owner) { ... }

    @PostAuthorize("returnObject.owner == authentication.name")
    public Order one(long id) { ... }
}
```

`#owner` é o parâmetro com esse nome, e `returnObject` é a resposta.

### Onde ela não protege

A usuária `ana` não é administradora, e o método tem `@PreAuthorize("hasRole('ADMIN')")`:

| Chamada | Resposta |
|---|---|
| Direto, de outra classe | 403 |
| De outro método da **mesma classe** | **200, executou** |
| Método `final` | **200, executou** |

O Spring coloca um objeto na frente do seu, o proxy, e é o proxy que confere. Uma chamada interna (`this.admin()`) não passa por ele, e um método `final` não pode ser substituído por ele.

Então: coloque a anotação no método chamado **de fora**, não use `final`, e escreva um teste que chama o bean com um usuário sem permissão. Em Kotlin, os métodos são `final` por padrão: use o plugin `kotlin-spring`.

### O `@PostAuthorize` chega depois

O método que anotei com ele grava uma linha e devolve algo de outro usuário. A resposta foi 403, e **a gravação já tinha acontecido**.

Use só para leitura: busque o pedido e confira o dono. Para tudo que grava, use `@PreAuthorize`. Se você precisa carregar o dado para decidir, chame outro bean na expressão:

```java
@PreAuthorize("@orderAccess.isOwner(#id, authentication.name)")
public void cancel(long id) { ... }
```

A regra vira Java normal, simples de testar.

### O 403 que virou 500

Se você tem um `@ExceptionHandler(Exception.class)`, ele também pega o acesso negado. No meu teste, o cliente recebeu **500** com `AuthorizationDeniedException`. Trate-o antes do geral:

```java
@ExceptionHandler(AccessDeniedException.class)
void denied(AccessDeniedException e) { throw e; }
```

Lançar de novo devolve a decisão ao Spring Security, que responde 401 ou 403.

### Mascarar, em vez de recusar

```java
class Mask implements MethodAuthorizationDeniedHandler {
    public Object handleDeniedInvocation(MethodInvocation call, AuthorizationResult result) {
        return "***";
    }
}

@PreAuthorize("hasRole('ADMIN')")
@HandleAuthorizationDenied(handlerClass = Mask.class)
public String taxNumber() { ... }
```

Com o `Mask` declarado como bean, a `ana` recebeu `***` e uma resposta 200. Serve para um campo escondido dentro de uma página que a pessoa pode ver.

### Rota ou método?

Use **os dois**. A rota fecha as áreas (`/admin/**`), e vale até para um controller novo que alguém esqueceu de anotar. O método confere o dado, e também protege de quem chama por uma fila ou por uma tarefa agendada.

## Trade-offs

- **Um método sem anotação está aberto.** A segurança no método não tem um "negue o resto".
- **As expressões são texto.** Um erro no nome só aparece ao executar. Mantenha-as curtas, ou chame um bean.
- **Para filtrar listas, filtre na consulta ao banco.** Trazer tudo para descartar depois é lento, e o `@PreFilter` tem as próprias armadilhas.

## Documentation Links

- Laurențiu Spilcă, "Spring Security in Action" (Manning, 2020) — Chapter 16, "Global method security: Pre- and postauthorizations", sections 16.1-16.4, p. 388-412 — doc
- [Spring Security Reference — Method Security](https://docs.spring.io/spring-security/reference/servlet/authorization/method-security.html) — doc
- [Spring Security API — EnableMethodSecurity](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/config/annotation/method/configuration/EnableMethodSecurity.html) — doc
- [Spring Security API — EnableGlobalMethodSecurity (deprecated)](https://docs.spring.io/spring-security/site/docs/current/api/org/springframework/security/config/annotation/method/configuration/EnableGlobalMethodSecurity.html) — doc
- [Spring Security 5.8 Migration Guide — Authorization Migrations](https://web.archive.org/web/20240301043726/https://docs.spring.io/spring-security/reference/5.8/migration/servlet/authorization.html) — doc
- [Spring Security 6.5 Migration Guide — Compile With -parameters](https://docs.spring.io/spring-security/reference/6.5/migration/servlet/authorization.html) — doc
