---
version: 1.2
updatedAt: 2026-12-24
title: "Testando Spring com SpringExtension"
summary: "Os testes passavam sozinhos e falhavam juntos: too many clients already. A causa era o 14º contexto do Spring aberto. Como o Spring reaproveita o contexto entre os testes, e o que faz ele criar outro."
---
## Objective

Quando um teste usa o Spring, ele precisa do **contexto**: o conjunto de objetos prontos (os beans) que o Spring cria e conecta. Criá-lo é lento, então o Spring o guarda e reaproveita nas próximas classes:

| Classe de teste | Tempo | Contextos criados |
|---|---|---|
| O primeiro `@SpringBootTest` | 1.610 ms | 1 |
| O segundo, igual | **15 ms** | 1 |
| O terceiro, com um `@MockitoBean` | 273 ms | **2** |

Um detalhe na anotação fez o Spring criar outro. Em um projeto grande, isso se repete dezenas de vezes.

Esta lição mostra como o reaproveitamento funciona, e como não perdê-lo.

## Use Cases

- Testes que ficam mais lentos a cada classe.
- O erro `too many clients already`, que só aparece quando tudo roda junto.
- Testar alguns beans sem subir a aplicação inteira.

## Deep Dive

Rodei tudo com Spring Boot 4.2 e PostgreSQL 18, em uma aplicação pequena. Na sua, cada contexto deve levar alguns segundos.

### O menor teste com Spring

```java
@SpringJUnitConfig(CartTests.Config.class)
class CartTests {

    @Configuration
    static class Config {
        @Bean Cart cart() { return new Cart(); }
    }

    @Autowired Cart cart;

    @Test
    void startsEmpty() {
        assertEquals(0, cart.total);
    }
}
```

O `@SpringJUnitConfig` diz ao JUnit para pedir o contexto ao Spring, e o Spring preenche o `@Autowired`. Em código antigo você vai ver as duas anotações separadas, `@ExtendWith(SpringExtension.class)` e `@ContextConfiguration`. Fazem o mesmo. O `@SpringBootTest` já inclui isso.

### O que faz ele criar outro contexto

O Spring compara a configuração das classes. Se **qualquer coisa** for diferente, ele cria outro:

| Diferença | Contexto novo? |
|---|---|
| Nenhuma | Não |
| `@MockitoBean` de algo que a outra não tem | Sim |
| `properties = "x=1"` | Sim, um para cada valor |
| Perfil ativo diferente | Sim |
| `@DirtiesContext` | Sim: joga o atual fora, e a próxima classe paga |

A solução é ter poucas combinações. Coloque as comuns em uma classe base ou em uma única anotação sua:

```java
@SpringBootTest
@ActiveProfiles("test")
abstract class IntegrationTest {
    @MockitoBean MailSender mail;      // o mesmo para todos
}
```

### `too many clients already`

Os contextos ficam abertos até o fim, e cada um tem as suas próprias conexões com o banco. Criei classes com configurações diferentes:

| Contextos abertos | Conexões |
|---|---|
| 5 | 31 |
| 10 | 68 |
| 13 | 96 |
| 14 | **`FATAL: sorry, too many clients already`** |

O PostgreSQL aceita 100 por padrão. A classe que falha não é a culpada: ela só foi a 14ª. É por isso que ela passa sozinha.

Um teste usa uma conexão por vez, ou pouco mais. Então diminua o limite de cada contexto:

```properties
# src/test/resources/application-test.properties
spring.datasource.hikari.maximum-pool-size=2
```

Com isso, 18 contextos usaram 33 conexões, e tudo passou.

### O estado passa de um teste para o outro

O contexto é o mesmo, então o bean é o mesmo. Em um teste, somei 10 ao carrinho. No seguinte, o total começou em 10, e não em 0. Beans não deveriam guardar dados assim. Se for inevitável, limpe no `@BeforeEach`, que é muito mais barato do que o `@DirtiesContext`.

## Trade-offs

- **Nem tudo precisa do Spring**: para testar uma regra, crie o objeto com `new`. Leva menos de 1 ms.
- **O `@MockitoBean` é prático e custa um contexto**: junte os mocks em um lugar só.
- **O `@DirtiesContext` esconde o problema**: ele deixa a suíte mais lenta, em vez de resolver quem deixou sujeira para trás.
- **Subir só uma parte**: `@WebMvcTest` e `@DataJpaTest` sobem mais rápido, e cada um é mais um contexto. Veja [testes no Spring Boot](/spring-concepts/spring-boot-test-slices-testcontainers-and-service-connection).

## Lab

Neste lab você recebe `MessageService` e `AppConfig` **prontos e funcionando**. Seu trabalho é escrever quatro testes ordenados em `MessageServiceContextLifecycleTest` que contam uma história contínua. A ideia central é sentir que o Spring TestContext guarda em cache e reaproveita o `ApplicationContext` entre métodos com a mesma configuração, e que é o `@DirtiesContext` que força a construção de um contexto novo.

**O cenário**

É um teste Spring simples, sem Spring Boot e sem component scan. O estado mutável do serviço é o que torna visível o vazamento entre testes.

- `MessageService`: guarda um histórico em memória. `addMessage` acrescenta e `getHistory` devolve uma visão não modificável.
- `AppConfig`: configuração Java com o `@Bean messageService()`. O contador estático `creationCount` sobe sempre que o Spring realmente chama esse método, ou seja, a cada contexto novo.
- `MessageServiceContextLifecycleTest`: usa `@ExtendWith(SpringExtension.class)` e `@ContextConfiguration(classes = AppConfig.class)`. Os testes têm `@Order(1)` a `@Order(4)` com `@TestMethodOrder(MethodOrderer.OrderAnnotation.class)` de propósito: a história só faz sentido na ordem escrita.

**O que você vai fazer, passo a passo**

1. **Primeiro teste (TODO-00).** Confira que `AppConfig.creationCount.get()` é 1 (o contexto acabou de ser criado), adicione uma mensagem ("first") e confira que o histórico tem 1 item.
2. **Segundo teste (TODO-01).** Confira que o contador continua em 1 (nenhum contexto novo) e que o histórico já contém "first", a mensagem do teste anterior. É a prova de que o mesmo contexto e a mesma instância do bean serviram os dois testes. Esse vazamento é exatamente o que o `@DirtiesContext` existe para impedir.
3. **Sujar o contexto (TODO-02).** O terceiro teste já está anotado com `@DirtiesContext`. Só adicione outra mensagem ("third"). Não precisa assert sobre o contador: o papel dele é mutar o estado e marcar o contexto para descarte.
4. **Contexto novo (TODO-03).** No quarto teste, confira que o contador agora é 2 e que o histórico está vazio. Se ele visse "first" ou "third", o `@DirtiesContext` teria falhado em forçar um contexto novo.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar por que o contador fica em 1 nos testes 1 e 2 e vai a 2 só no teste 4, e o que quebraria se a ordem dos testes não fosse fixada.

**Desafios opcionais**

- **TODO-04:** adicione um quinto `@Test` com `@Order(5)` afirmando que `messageService.getHistory().add("x")` lança `UnsupportedOperationException`, já que `getHistory()` devolve uma visão não modificável.

**Pré-requisitos:** fundamentos de JUnit 5 e ler `MessageService` e `AppConfig` em `src/main/java`, principalmente o que `AppConfig.creationCount` conta e quando ele sobe.

**Como rodar:** clone o repositório, entre em `testing-concepts/spring-testcontext-and-springextension` e rode `mvn test` (ou, da raiz, `mvn -pl testing-concepts/spring-testcontext-and-springextension test`). Os quatro métodos começam com `fail("TODO-NN: not implemented yet")`, então os testes vermelhos são o seu checklist.

## Documentation Links

- [Spring TestContext Framework: documentação do Spring Framework](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework.html) (doc)
- [`@SpringJUnitConfig` / SpringExtension: anotações de teste do Spring](https://docs.spring.io/spring-framework/reference/testing/annotations/integration-junit-jupiter.html) (doc)
- [Cache de Contexto: documentação de teste do Spring Framework](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/caching.html) (doc)
- [Referência de configuração do HikariCP (`maximum-pool-size`, `minimum-idle`)](https://github.com/brettwooldridge/HikariCP#gear-configuration-knobs-baby) (doc)
- [JUnit in Action, 3rd Ed., Cap. 16, "Testing Spring applications," pp. 311-336 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
