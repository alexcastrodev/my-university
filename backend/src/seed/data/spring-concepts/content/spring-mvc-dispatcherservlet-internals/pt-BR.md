---
version: 1.2
updatedAt: 2026-12-24
title: "Internals do DispatcherServlet: Handler Mapping, Adapters e Message Converters"
summary: O caminho de um pedido no Spring MVC, qual passo dá 404, 405, 415 ou 406, e o cabeçalho que some.
---
## Objective

Antes de o seu método rodar, o Spring dá vários passos, e cada erro vem de um passo diferente. Saber qual deles dá 404, 405, 415 ou 400 encurta muito a busca. Esta lição segue um pedido passo a passo e mostra um cabeçalho que some só em algumas rotas.

## Use Cases

- Descobrir por que o método não foi chamado.
- Escolher entre um filtro, um interceptor e o `@ControllerAdvice`.
- Entender um 406 ou um 415.

## Deep Dive

Rodei tudo com Spring Boot 4.2 e Spring Framework 7.1, anotando cada passo.

### O caminho de um pedido

```java
@RestController
@RequestMapping("/products")
class ProductController {

    @GetMapping("/{id}")
    Product one(@PathVariable Long id) { ... }

    @PostMapping
    ResponseEntity<Product> add(@Valid @RequestBody NewProduct body) {
        Product saved = service.save(body);
        return ResponseEntity.created(URI.create("/products/" + saved.id())).body(saved);
    }
}
```

```mermaid
sequenceDiagram
    participant C as Cliente
    participant D as DispatcherServlet
    participant I as Interceptor
    participant K as Controller
    C->>D: POST /products
    D->>D: qual método? (404, 405)
    D->>I: preHandle
    D->>D: lê o corpo (400, 415)
    D->>K: chama o método
    K-->>D: objeto
    D->>D: escreve o JSON (406)
    D->>I: postHandle, afterCompletion
    D-->>C: status e JSON
```

O `DispatcherServlet` recebe tudo. Ele acha o método, preenche os parâmetros, chama, e transforma a resposta em JSON.

### Cada erro tem o seu passo

| Pedido | Resposta | O método foi executado? |
|---|---|---|
| Endereço que não existe | 404 | não |
| `DELETE` onde só existe `GET` | 405, com `Allow: GET` | não |
| Corpo em `text/plain` | 415 | não |
| `/products/abc`, com id `Long` | 400 | não |
| JSON quebrado, ou recusado pelo `@Valid` | 400 | não |
| Cliente só aceita XML | 406 | **sim** |

O último é perigoso: o método roda, grava no banco, e só ao escrever a resposta o Spring descobre que não sabe fazer XML. O cliente vê um erro, e o pedido foi criado.

Para recusar antes, declare o que você produz:

```java
@PostMapping(produces = "application/json")
```

### Qual rota ganha?

Com `/products/{id}` e `/products/latest`, o pedido `/products/latest` foi para a segunda. Ganha a mais específica, e não a primeira do arquivo. A barra no fim importa: `/products/5/` deu 404.

### O status não é automático

Um `@PostMapping` que devolve um objeto responde **200**, e não 201. Use `ResponseEntity.created(...)`, como acima, ou `@ResponseStatus(HttpStatus.CREATED)`. E devolver `null` dá 200 com o corpo vazio, e não 404.

### Um campo a mais é ignorado

Enviei `"admin": true` para um record sem esse campo. Foi aceito, com 200, e descartado. É seguro com um record feito para o pedido. Se você recebe a **entidade** direto, um campo `admin` que exista nela seria preenchido por quem envia.

### Filtro, interceptor ou advice?

| | Vê | Use para |
|---|---|---|
| Filtro | tudo, antes do Spring MVC | segurança, identificador do pedido |
| `HandlerInterceptor` | qual método será chamado | medir por rota |
| `@RestControllerAdvice` | as exceções | erros em um só formato |

### O cabeçalho que some

Coloquei um cabeçalho no `postHandle`. Ele chegou nas respostas de um objeto e **não chegou** nas de `ResponseEntity` e `String`. Nessas, a resposta já tinha sido enviada. Coloque cabeçalhos em um filtro ou no `preHandle`, antes do método.

Outra surpresa: em um erro, o interceptor rodou duas vezes, porque o Spring faz uma segunda chamada interna, a `/error`. Se você conta pedidos nele, os erros contam em dobro.

### Veja o que foi registrado

```properties
logging.level.web=DEBUG
```

Mostra qual método respondeu cada pedido. Com o Actuator, `/actuator/mappings` lista todas as rotas.

## Trade-offs

- **Não crie passos próprios cedo.** Quase tudo se resolve com `@Valid`, um advice e um filtro.
- **Virtual threads mudam quem executa,** mas os passos são os mesmos. O WebFlux é outro caminho, com outras classes.
- **Nomes antigos:** o `MappingJackson2HttpMessageConverter` deu lugar ao `JacksonJsonHttpMessageConverter`, com o Jackson 3.

## Documentation Links

- [Java Web Internals: Unlock the secrets of Java web servers, frameworks, and application architecture (Packt, 2025) — Chapter 7, "Understanding internally how a request works in the Spring framework"](https://www.packtpub.com/en-us/product/java-web-internals-9781835889738) — doc
- [Spring Framework Reference — Annotated Controllers: @RequestMapping](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-requestmapping.html) — doc
- [Spring Framework Reference — Method Arguments (argument resolvers)](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-methods/arguments.html) — doc
- [Spring Framework Reference — HttpMessageConverter](https://docs.spring.io/spring-framework/reference/web/webmvc/message-converters.html) — doc
- [Spring Framework Reference — DispatcherServlet](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-servlet.html) — doc
