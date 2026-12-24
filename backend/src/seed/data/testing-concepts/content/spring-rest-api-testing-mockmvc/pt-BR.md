---
version: 1.1
updatedAt: 2026-12-24
title: "Testando uma API REST com MockMvc"
summary: Como testar rotas, validação e JSON com o MockMvc e como perceber uma senha na resposta ou um @Valid esquecido.
---
## Objective

O `MockMvc` chama o seu controller sem abrir uma porta. Ele é rápido e verifica a rota, a validação, o status e o JSON. Esta lição mostra como usá-lo e dois problemas que ele pode esconder: uma senha na resposta e um erro tratado de forma diferente do servidor real.

## Use Cases

- Garantir que um pedido inválido recebe 400.
- Verificar o JSON exato que um cliente recebe.
- Testar o 404 de um item que não existe.

## Deep Dive

Rodei tudo com Spring Boot 4.2.1.

### Um teste do controller

```java
@WebMvcTest(CustomerController.class)
class CustomerControllerTest {
  @Autowired MockMvc mvc;
  @MockitoBean CustomerService service;

  @Test
  void returnsTheCustomer() throws Exception {
    when(service.find(1L)).thenReturn(new Customer("ana@example.com", "Ana"));

    mvc.perform(get("/customers/1"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Ana"));
  }
}
```

O `@WebMvcTest` inicia só a parte web. O serviço não existe ali, então o `@MockitoBean` fornece um substituto.

### O teste acima passa com uma senha na resposta

O meu controller devolvia a entidade diretamente. Este era o corpo real:

```json
{"credit": 0, "email": "a@x.com", "id": null, "name": "Ana", "passwordHash": "s3cr3t"}
```

| Verificação | Resultado |
|---|---|
| `jsonPath("$.name").value("Ana")` | **passa** |
| `content().json(...)` | **passa**: ele ignora campos a mais |
| `content().json(..., JsonCompareMode.STRICT)` | falha |

O `jsonPath` só olha o campo que você pede. Em pelo menos um teste por rota, compare tudo:

```java
.andExpect(content().json("""
    {"id": 1, "name": "Ana", "email": "ana@example.com"}
    """, JsonCompareMode.STRICT));
```

E a correção no código: devolva um record só com os campos públicos, e não a entidade.

### Teste as recusas

São os testes que mais encontram erros, porque ninguém tenta à mão:

| Pedido | Com `@Valid` | Sem `@Valid` |
|---|---|---|
| `{"email": "x", "name": ""}` | 400 | **201**: ele salvou |
| JSON quebrado | 400 | 400 |
| sem `Content-Type` | 415 | 415 |

As regras no record (`@Email`, `@NotBlank`) não fazem nada sem o `@Valid` no parâmetro. O Spring não dá nenhum aviso. Só um teste mostra isso.

### Um erro sem tratamento

Um controller lançou `IllegalStateException`, e nenhum `@ExceptionHandler` a tratou:

| Onde | O que acontece |
|---|---|
| `MockMvc` | o `perform` **lança** `ServletException`; não há um status 500 para verificar |
| servidor real | resposta 500, com o JSON da página de erro |

Para testar o 500 de verdade, use um servidor:

```java
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT)
@AutoConfigureRestTestClient
class ErrorPageTest {
  @Autowired RestTestClient client;

  @Test
  void answers500() {
    client.get().uri("/broken").exchange()
        .expectStatus().is5xxServerError();
  }
}
```

Erros tratados por um `@RestControllerAdvice` funcionam normalmente no `MockMvc`: o `@WebMvcTest` carrega essa classe.

## Trade-offs

- **O serviço é um mock.** Este teste não prova que os dados chegam ao banco. Tenha um teste completo do caminho principal.
- **Comparar o JSON inteiro quebra quando você acrescenta um campo.** Essa é a ideia: quem acrescenta decide se ele pode ser público.
- **Não teste o Spring.** Um teste por rota e por recusa basta. As combinações de uma regra são testadas sem a web.

## Lab

Neste lab você recebe `ItemController` e `ItemServiceImpl` **prontos e funcionando**. Seu trabalho é testar o controller na camada web com `MockMvc`, com o serviço real trocado por um mock do Mockito via `@WebMvcTest`. A ideia central é sentir o que um slice faz: carrega só a infraestrutura MVC e o controller que você nomeia, e você roteiriza o colaborador a cada teste, sem subir a aplicação inteira.

**O cenário**

Um catálogo de itens exposto por uma API REST.

- `ItemController`: `GET /items` devolve a lista e `GET /items/{id}` devolve o item, ou 404 por `ResponseEntity.notFound()` quando não existe.
- `ItemService`: a interface que o controller recebe pelo construtor (`findAll()` e `findById(Long)`, que devolve `Optional<Item>`).
- `ItemServiceImpl`: a implementação real, um `@Service` com três itens. O slice nunca a carrega, e é exatamente isso que um dos testes vai provar.
- `Item`: um record com `id`, `name` e `category`.
- `ItemControllerTest`: usa `@WebMvcTest(ItemController.class)`, um `MockMvc` e um `@MockitoBean ItemService`.

**O que você vai fazer, passo a passo**

1. **Listar itens (TODO-00).** Roteirize `itemService.findAll()` para devolver dois `Item` à sua escolha. Faça `GET /items`, confira `status().isOk()` e use `jsonPath` para checar que o array tem tamanho 2 e que `$[0].name` bate com o primeiro item.
2. **Buscar um item existente (TODO-01).** Roteirize `itemService.findById(1L)` com `Optional.of(...)`. Faça `GET /items/1`, confira 200 e compare `$.id` e `$.name` com os campos do item.
3. **Buscar um item ausente (TODO-02).** Roteirize `findById(999L)` para devolver `Optional.empty()`, faça `GET /items/999` e confira `status().isNotFound()`. O controller mapeia a ausência para 404, nunca para corpo nulo com 200.
4. **Provar o que o slice não carrega (TODO-03).** Embrulhe `applicationContext.getBean(ItemServiceImpl.class)` em `assertThrows(NoSuchBeanDefinitionException.class, ...)`. Se passar, o `@WebMvcTest` carregou só a camada web, o oposto do que um `@SpringBootTest` faria com o mesmo controller.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar por que o `ItemServiceImpl` não aparece no contexto, por que sem o `@MockitoBean` o teste nem subiria (o controller precisa de um `ItemService`) e o que o teste do passo 4 ensina sobre o escopo de um slice.

**Desafios opcionais**

- **TODO-04:** use `Mockito.verify(itemService)` para provar que `getById(...)` chamou `itemService.findById(...)` com exatamente o id do path variable, e não só que a resposta parecia certa.

**Pré-requisitos:** o lab de Test Doubles: Stubs and Mocking (`when`/`verify` do Mockito) e ler `ItemController`, `ItemService` e `ItemServiceImpl` em `src/main/java` antes de escrever qualquer teste.

**Como rodar:** clone o repositório, entre em `testing-concepts/spring-rest-api-testing-mockmvc` e rode `mvn test` (ou, da raiz, `mvn -pl testing-concepts/spring-rest-api-testing-mockmvc test`). Os métodos de teste começam com `fail("TODO-NN: not implemented yet")`, então os testes vermelhos são o seu checklist.

## Documentation Links

- [Testando a Camada Web com MockMvc: referência do Spring Boot](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html#testing.spring-boot-applications.with-mock-environment) (doc)
- [Auto-configuração do `@WebMvcTest`: referência do Spring Boot](https://docs.spring.io/spring-boot/appendix/test-auto-configuration/index.html) (doc)
- [`@MockitoBean` / `@MockitoSpyBean` (substitui `@MockBean`): Spring Framework](https://docs.spring.io/spring-framework/reference/testing/annotations/integration-spring/annotation-mockitobean.html) (doc)
- [MockMvc / `MockMvcResultMatchers`: teste do Spring Framework](https://docs.spring.io/spring-framework/reference/testing/mockmvc.html) (doc)
- [JUnit in Action, 3rd Ed., Cap. 18, "Testing a REST API," pp. 359-372 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
