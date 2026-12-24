---
version: 1.1
updatedAt: 2026-12-24
title: "Testando Aplicações Spring Boot"
summary: Quanto da aplicação iniciar em cada teste e por que um mock diferente por classe deixa a suíte lenta, com tempos medidos.
---
## Objective

O Spring Boot pode iniciar a aplicação inteira para um teste, ou só uma parte dela. Esta lição mostra como escolher e como evitar o principal motivo de suítes lentas: iniciar a aplicação de novo sem necessidade. Eu medi.

## Use Cases

- Testar uma compra do serviço até o banco.
- Testar só um controller ou só uma consulta.
- Descobrir por que a suíte leva 15 minutos.

## Deep Dive

Rodei tudo com Spring Boot 4.2.1 e PostgreSQL 17.

### Escolha quanto iniciar

| Anotação | Inicia | Use para |
|---|---|---|
| nenhuma | nada: só `new` | regras de negócio |
| `@WebMvcTest(X.class)` | o controller, a validação, o tratamento de erros | rotas, JSON, status |
| `@DataJpaTest`, `@JdbcTest` | a parte do banco | consultas e mapeamento |
| `@SpringBootTest` | tudo | um caminho completo, configuração |

Comece pelo topo da tabela. Se um teste não precisa do Spring, não use o Spring.

### Um teste com tudo

```java
@SpringBootTest
@Import(Database.class)
class SignUpTest {
  @Autowired CustomerService service;
  @Autowired Customers customers;

  @Test
  void savesTheCustomer() {
    service.create("ana@example.com");

    assertTrue(customers.findByEmail("ana@example.com").isPresent());
  }
}
```

E o banco, compartilhado por todas as classes de teste:

```java
@TestConfiguration(proxyBeanMethods = false)
class Database {
  @Bean
  @ServiceConnection
  PostgreSQLContainer postgres() {
    return new PostgreSQLContainer("postgres:17");
  }
}
```

O `@ServiceConnection` preenche o endereço, o usuário e a senha. Você não escreve uma URL.

### O Spring guarda a aplicação entre as classes

Iniciar é lento, então o Spring reaproveita a mesma aplicação quando a configuração é **idêntica**. Medi classes com um teste simples cada:

| Classe | Tempo | Aplicação nova? |
|---|---|---|
| a primeira | 3,7 s, com o PostgreSQL | sim |
| a mesma configuração | **0,004 s** | não |
| com um `@MockitoBean` | 0,29 s | **sim** |
| com `properties = "a.b=1"` | 0,18 s | **sim** |

A minha aplicação é muito pequena. Em uma real, cada "sim" pode custar de 5 a 20 segundos. Vinte classes com mocks diferentes são vinte aplicações.

### Como manter a suíte rápida

1. Coloque as anotações comuns em **uma** classe base ou anotação e use-a em todas.
2. Se várias classes precisam do mesmo mock, declare-o na classe base.
3. Evite o `@DirtiesContext`: ele joga a aplicação fora. Em vez disso, limpe os dados (veja `database-testing-lifecycle-and-scope`).
4. Para ver quantas aplicações iniciam, conte o logotipo do Spring no log dos testes.

### Com ou sem um servidor real

Por padrão, o `@SpringBootTest` não abre uma porta. Com `webEnvironment = RANDOM_PORT`, há um servidor real, e o teste faz chamadas HTTP. Use quando o servidor importa: filtros, página de erro, cabeçalhos. Nesse modo, o `@Transactional` no teste **não** desfaz o que o servidor salvou (veja `database-testing-prerequisites-and-transactions`).

## Trade-offs

- **Uma fatia não prova que as partes se encaixam.** Tenha pelo menos um `@SpringBootTest`.
- **O `@MockBean` não existe mais.** Ele foi removido no Spring Boot 4. Use o `@MockitoBean`.
- **O teste precisa estar em um pacote abaixo da classe principal.** O Spring procura a configuração subindo a partir do pacote do teste.

## Lab

Neste lab você recebe uma aplicação Spring Boot **pronta e funcionando** (`OrderService`, `InventoryService`, `InventoryListener` e `GreetingController`) e duas classes de teste com métodos que falham de propósito. Seu trabalho é escrever dois tipos diferentes de teste sobre a mesma aplicação: um `@SpringBootTest` com o contexto completo e um slice estreito com `@WebMvcTest`. A ideia central é ver com os próprios olhos quando cada um é a ferramenta certa: o slice é barato e testa uma camada isolada, o contexto completo é o único que prova que os beans realmente colaboram.

**O cenário**

Fazer um pedido atualiza o estoque, mas sem que um bean chame o outro.

- `OrderService.placeOrder(order)`: só publica um `OrderPlacedEvent`. Nunca fala com o `InventoryService`.
- `InventoryListener`: um `@EventListener` que reage ao evento e chama `InventoryService.reserve(...)`. Roda de forma síncrona na thread de quem publicou, então quando `placeOrder` retorna o estoque já mudou.
- `InventoryService`: estoque em memória (`widget` com 100 e `gadget` com 50). `reserve` lança `IllegalArgumentException` para produto desconhecido e `IllegalStateException` se faltar estoque.
- `GreetingController`: `GET /greeting` devolve "Hello, Kurz!" e não tem colaboradores.
- `OrderPlacingIntegrationTest` (`@SpringBootTest`) e `GreetingControllerSliceTest` (`@WebMvcTest(GreetingController.class)`) são os testes a completar.

**O que você vai fazer, passo a passo**

1. **Provar a cadeia ponta a ponta (TODO-00).** Em `OrderPlacingIntegrationTest`, chame `orderService.placeOrder(new Order("widget", 10))` e confira que `inventoryService.getStock("widget")` agora é 90. Só funciona porque o contexto completo liga evento, listener e serviço como as mesmas instâncias que você injetou. Um slice `@WebMvcTest` nem carregaria o `InventoryListener`.
2. **Provar o efeito cumulativo (TODO-01).** Faça dois pedidos de 5 unidades de "gadget" e confira o estoque indo de 50 para 45 e depois para 40. Isso mostra que o estado mudado por um bean é visto por outro, porque todos compartilham o mesmo contexto em cache.
3. **Testar o endpoint pelo slice (TODO-03).** Em `GreetingControllerSliceTest`, faça `GET /greeting` com `MockMvc`, confira `status().isOk()` e o corpo "Hello, Kurz!" com `content().string(...)`.
4. **Provar o que o slice não carrega (TODO-04).** Confira que `applicationContext.getBeanNamesForType(InventoryService.class)` tem tamanho 0. O controller não depende do serviço, então o slice nunca o carrega: escolher entre `@SpringBootTest` e slice não é só velocidade, é quais beans entram no teste.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar por que o teste de estoque não faria sentido com um mock do `InventoryService`, e por que o slice testa só uma camada mas inicia bem mais rápido.

**Desafios opcionais**

- **TODO-02:** confira que `orderService.placeOrder(new Order("unknown", 1))` lança `IllegalArgumentException`. Como o `@EventListener` é síncrono por padrão, a exceção do `reserve` volta por `publishEvent(...)` até a sua chamada.

**Pré-requisitos:** o lab de Spring REST API Testing with MockMvc (`@WebMvcTest`, `MockMvc`) e ler `OrderService`, `InventoryService`, `InventoryListener`, `OrderPlacedEvent` e `GreetingController` em `src/main/java` antes de escrever qualquer teste.

**Como rodar:** clone o repositório, entre em `testing-concepts/spring-boot-testing` e rode `mvn test` (ou, da raiz, `mvn -pl testing-concepts/spring-boot-testing test`). Os métodos de teste começam com `fail("TODO-NN: not implemented yet")`, então os testes vermelhos são o seu checklist.

## Documentation Links

- [Testando Aplicações Spring Boot: referência do Spring Boot](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html) (doc)
- [Auto-configuração de fatias de teste (`@WebMvcTest`, `@DataJpaTest`, ...)](https://docs.spring.io/spring-boot/appendix/test-auto-configuration/index.html) (doc)
- [`@MockitoBean` / `@MockitoSpyBean` (substitui `@MockBean`): Spring Framework](https://docs.spring.io/spring-framework/reference/testing/annotations/integration-spring/annotation-mockitobean.html) (doc)
- [JUnit in Action, 3rd Ed., Cap. 17, "Testing Spring Boot applications," pp. 337-357 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
