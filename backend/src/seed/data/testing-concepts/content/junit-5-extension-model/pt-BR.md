---
version: 1.1
updatedAt: 2026-12-24
title: "Modelo de Extensão do JUnit 5"
summary: Como usar as extensões prontas do JUnit, escrever uma que compartilha um servidor entre classes e saber a ordem em que várias delas rodam.
---
## Objective

Uma extensão acrescenta comportamento aos testes do JUnit: ela cria um objeto, inicia um servidor ou decide se um teste roda. O `@SpringBootTest`, o Mockito e o Testcontainers funcionam assim. Esta lição mostra o que já existe pronto, como escrever uma extensão útil com poucas linhas e em que ordem várias delas rodam.

## Use Cases

- Iniciar um servidor lento uma vez e usá-lo em muitas classes.
- Rodar um teste só quando existe uma chave de API.
- Entender o que o `@ExtendWith(MockitoExtension.class)` faz.

## Deep Dive

Rodei tudo com JUnit 6.1.

### Primeiro veja se já existe

```java
@Test
@EnabledIfEnvironmentVariable(named = "API_KEY", matches = ".+")
void callsTheRealApi() { }

@Test
@EnabledOnOs(OS.LINUX)
void usesLinuxSockets() { }

@Test
void savesTheReport(@TempDir Path directory) { }
```

O `@TempDir` cria uma pasta e a apaga no fim. Há também condições para a versão do Java, a propriedade do sistema e um método seu, com `@EnabledIf`.

### Uma extensão que compartilha um servidor

```java
class FakeServerExtension implements ParameterResolver {
  private static final Namespace NAMESPACE = Namespace.create(FakeServerExtension.class);

  @Override
  public boolean supportsParameter(ParameterContext parameter, ExtensionContext context) {
    return parameter.getParameter().getType() == FakeServer.class;
  }

  @Override
  public Object resolveParameter(ParameterContext parameter, ExtensionContext context) {
    return context.getRoot().getStore(NAMESPACE)
        .computeIfAbsent(FakeServer.class, key -> new FakeServer(), FakeServer.class);
  }
}
```

```java
@ExtendWith(FakeServerExtension.class)
class PaymentTest {
  @Test
  void pays(FakeServer server) {
    assertTrue(server.isRunning());
  }
}
```

- O `ParameterResolver` entrega um valor ao parâmetro de um teste.
- O **store** guarda objetos entre os testes. No `getRoot()`, o objeto vale para a execução inteira.
- Se o objeto implementa `AutoCloseable`, o JUnit o fecha no fim. Você não precisa de `@AfterAll`.

Usei em duas classes, com três testes. O servidor abriu **uma vez** e fechou **uma vez**, no fim de tudo.

No JUnit 5, o método se chama `getOrComputeIfAbsent`.

### Os momentos em que uma extensão pode agir

| Interface | Quando |
|---|---|
| `ExecutionCondition` | decide se o teste roda |
| `BeforeAllCallback`, `AfterAllCallback` | uma vez por classe |
| `BeforeEachCallback`, `AfterEachCallback` | em cada teste |
| `ParameterResolver` | entrega um parâmetro |
| `TestExecutionExceptionHandler` | quando o teste lança um erro |
| `TestWatcher` | recebe o resultado final |

### A ordem é a que você escreve

Declarei duas extensões e registrei as chamadas:

| Declaração | Ordem |
|---|---|
| `@ExtendWith({First.class, Second.class})` | antes de First, antes de Second, **teste**, depois de Second, depois de First |

Quem entra primeiro sai por último, como em blocos de `try`. O `@BeforeEach` da classe roda depois de todos os `before` das extensões. Por isso, um mock já existe quando o seu `@BeforeEach` começa.

### Com configuração: `@RegisterExtension`

Quando a extensão precisa de um valor, crie-a em um campo:

```java
@RegisterExtension
static final FakeServerExtension server = new FakeServerExtension(8089);
```

O WireMock usa essa forma.

## Trade-offs

- **Para uma classe só, o `@BeforeEach` é mais simples.** Escreva uma extensão quando a terceira classe precisar da mesma coisa.
- **Um objeto compartilhado pode levar dados de um teste para outro.** Limpe o estado dele em um `BeforeEachCallback`.
- **Extensões demais escondem o que o teste faz.** Quem lê o teste precisa entender de onde vem cada valor.
- **Uma condição pode esconder um teste para sempre.** No meu teste, `-Djunit.jupiter.conditions.deactivate=*` fez todos rodarem, inclusive os que têm `@Disabled`. Use de vez em quando para ver o que está desligado.

## Documentation Links

- [JUnit 5 User Guide: Modelo de Extensão](https://docs.junit.org/current/user-guide/#extensions) (doc)
- [JUnit 5 Jupiter API: `Extension`](https://junit.org/junit5/docs/current/api/org.junit.jupiter.api/org/junit/jupiter/api/extension/Extension.html) (doc)
- [JUnit in Action, 3rd Ed., Cap. 14, "JUnit 5 extension model," pp. 263-280 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
