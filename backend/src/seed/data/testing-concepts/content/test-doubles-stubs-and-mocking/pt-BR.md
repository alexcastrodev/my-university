---
version: 1.1
updatedAt: 2026-12-24
title: "Test Doubles: Stubs e Mocking"
summary: Quando usar um stub, um mock ou um fake, as surpresas do Mockito que fazem um teste errado passar e como remover o aviso de agente no Java 25.
---
## Objective

Um teste não deve cobrar um cartão real nem enviar um e-mail. No lugar dessas partes, você coloca um substituto. Esta lição mostra os três tipos que você usa de verdade, quando cada um é a escolha certa e as surpresas do Mockito que fazem um teste errado passar.

## Use Cases

- Testar uma compra sem chamar a empresa de pagamento.
- Simular um erro difícil de provocar, como um cartão recusado.
- Verificar que um e-mail foi enviado, ou que não foi.

## Deep Dive

Rodei tudo com Mockito 5.25, JUnit 6.1 e Java 25.

### Os três tipos

| Tipo | O que faz | Quando usar |
|---|---|---|
| **stub** | devolve uma resposta fixa | a classe precisa de um valor para continuar |
| **mock** | registra as chamadas, para serem conferidas | a chamada **é** o resultado: enviar, cobrar |
| **fake** | funciona de verdade, mas de forma simples | o teste salva e lê várias vezes |

Com o Mockito, o mesmo objeto pode ser um stub e um mock: o `when` faz o primeiro, e o `verify`, o segundo.

### Stub e mock

```java
@ExtendWith(MockitoExtension.class)
class CheckoutTest {
  @Mock PaymentGateway gateway;
  @Mock Mailer mailer;

  @Test
  void sendsReceiptWhenPaymentIsAccepted() {
    when(gateway.charge("ana", 1700)).thenReturn(true);

    new Checkout(gateway, mailer).pay("ana", 1700);

    verify(mailer).sendReceipt("ana", 1700);
  }

  @Test
  void doesNotSendReceiptWhenPaymentIsRefused() {
    when(gateway.charge("ana", 1700)).thenReturn(false);

    new Checkout(gateway, mailer).pay("ana", 1700);

    verify(mailer, never()).sendReceipt(anyString(), anyInt());
  }
}
```

A regra: **`when` para perguntas, `verify` para ordens.** Não verifique o `gateway.charge` com `verify` só porque ele foi chamado. Se o recibo saiu, a cobrança foi feita.

### Fake

```java
class FakeProducts implements Products {
  private final Map<String, Product> data = new HashMap<>();

  @Override
  public void save(Product product) {
    data.put(product.id(), product);
  }

  @Override
  public Optional<Product> find(String id) {
    return Optional.ofNullable(data.get(id));
  }
}
```

Ele tem poucas linhas, serve a muitos testes e não repete `when`. Para SQL, ele não substitui um banco real.

### O que um mock devolve sem `when`

| Tipo do método | Valor |
|---|---|
| `Optional` | `Optional.empty()` |
| `List` | lista vazia |
| `int`, `boolean` | `0`, `false` |
| `String` e os seus objetos | `null` |

Um `NullPointerException` em um teste com mocks costuma ser um `when` que falta, ou um com outro argumento: o `when(find(1))` não serve para o `find(2)`.

### Surpresas que eu confirmei

- **O `MockitoExtension` encontra um `when` que ninguém usou** e falha com `UnnecessaryStubbingException`. Isso é bom: mostra que o teste não faz o que você pensa. Sem a extensão, não há aviso.
- **Um mock guarda a referência, não uma cópia.** Se o código passa uma lista e depois a esvazia, o `verify` vê a lista vazia.
- **O `when(spy.method())` executa o método real.** Use `doReturn(value).when(spy).method()`.
- **Não misture um valor e `any()`.** O `f(anyInt(), "x")` dá `InvalidUseOfMatchersException`. Use `f(anyInt(), eq("x"))`.
- Classes `final` e records podem ter mocks, sem configuração.

### O aviso do Java 25

O Mockito modifica classes enquanto os testes rodam, e o Java avisa que isso será proibido no futuro:

```text
Mockito is currently self-attaching to enable the inline-mock-maker.
This will no longer work in future releases of the JDK.
```

No Maven, declare-o como um agente:

```xml
<plugin>
  <artifactId>maven-dependency-plugin</artifactId>
  <executions>
    <execution>
      <goals><goal>properties</goal></goals>
    </execution>
  </executions>
</plugin>
<plugin>
  <artifactId>maven-surefire-plugin</artifactId>
  <configuration>
    <argLine>-javaagent:${org.mockito:mockito-core:jar}</argLine>
  </configuration>
</plugin>
```

Se você usa o JaCoCo, comece com `@{argLine}`, como mostra `test-quality-and-testable-code`.

## Trade-offs

- **Um mock repete o que você acredita sobre o outro sistema.** Se o real se comporta de outra forma, o teste passa e a produção falha. Para HTTP, prefira o WireMock (veja `testing-http-clients-with-wiremock`).
- **Não faça mock de classes sem efeito externo.** Para um record, uma lista ou um cálculo, use o objeto real.
- **Não faça mock de uma biblioteca que não é sua.** Crie uma interface pequena sua e faça o mock dela.
- **Muitos mocks em um teste são um sinal sobre a classe,** não sobre o teste.

## Lab

Neste lab você recebe o `CheckoutService` **pronto e funcionando**. Seu trabalho é testá-lo com os dois tipos de test double que o artigo distingue: um **stub** escrito à mão, com comportamento fixo, e **mocks do Mockito**, com comportamento roteirizado a cada teste. A ideia central é sentir a diferença: o stub é escrito uma vez e serve a qualquer teste que precise de um gateway que sempre aprova, e o mock é ajustado por cenário e permite verificar interações.

**O cenário**

O `CheckoutService` cobra um cliente por um `PaymentGateway` e o avisa por um `ReceiptSender`. Os dois entram pelo construtor, e é isso que permite trocá-los por doubles em vez de chamar um processador de pagamento de verdade.

- `CheckoutService.checkout(customerId, amountCents)`: lança `IllegalArgumentException` se o valor não for positivo, cobra pelo gateway, e se for recusado envia "Payment declined" e lança `IllegalStateException`. Se for aprovado, envia o recibo e devolve o id da transação.
- `PaymentGateway.charge` devolve um `PaymentResult(approved, transactionId)`. `ReceiptSender.send(customerId, message)` tem um único método abstrato.
- `StubPaymentGateway` (em `src/test/java`): o stub, ainda por implementar.
- `CheckoutServiceTest`: já tem `mockGateway` e `mockReceiptSender` declarados com `@Mock` e `MockitoExtension`.

**O que você vai fazer, passo a passo**

1. **Escrever o stub (TODO-00).** Em `StubPaymentGateway.charge`, aprove sempre devolvendo um `PaymentResult` com `transactionId` "TXN-STUB", seja qual for o cliente ou o valor.
2. **Teste de granularidade grossa com o stub (TODO-01).** Monte um `CheckoutService` com `new StubPaymentGateway()` e um `ReceiptSender` que não faz nada (uma lambda `(customerId, message) -> {}`). Confira que `checkout("cust-1", 500)` devolve "TXN-STUB". Sem Mockito.
3. **Roteirizar uma aprovação (TODO-02).** Com `when(...).thenReturn(...)`, faça `mockGateway.charge("cust-1", 500)` devolver um resultado aprovado com id "TXN-1", chame `checkout` e confira que devolve "TXN-1".
4. **Roteirizar uma recusa (TODO-03).** Faça o gateway devolver `approved = false`, confira que `checkout` lança `IllegalStateException` e use `Mockito.verify(...)` para provar que `mockReceiptSender.send` foi chamado com o id do cliente e a mensagem exata "Payment declined".
5. **Provar que a validação vem primeiro (TODO-04).** Confira que `checkout("cust-1", 0)` lança `IllegalArgumentException` e use `Mockito.verifyNoInteractions(mockGateway, mockReceiptSender)` para provar que nenhum colaborador foi tocado.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar quando um stub basta e quando um mock é a ferramenta certa, e por que o teste do passo 5 precisa verificar a ausência de interações em vez de olhar o retorno.

**Desafios opcionais**

- **TODO-05:** escreva um teste que verifica os argumentos exatos com que `mockGateway.charge(...)` foi chamado, ou seja, a entrada do colaborador e não só a saída de `checkout()`.

**Pré-requisitos:** fundamentos de JUnit 5 (`@Test`, `assertThrows`) e ler `CheckoutService`, `PaymentGateway`, `ReceiptSender` e `PaymentResult` em `src/main/java` antes de escrever qualquer teste.

**Como rodar:** clone o repositório, entre em `testing-concepts/test-doubles-stubs-and-mocking` e rode `mvn test` (ou, da raiz, `mvn -pl testing-concepts/test-doubles-stubs-and-mocking test`). O stub lança `UnsupportedOperationException` e os testes começam com `fail("TODO-NN: not implemented yet")`, então os testes vermelhos mostram o que falta.

## Documentation Links

- [Mockito: site oficial](https://site.mockito.org) (doc)
- [Mockito API: classe `Mockito`](https://javadoc.io/doc/org.mockito/mockito-core/latest/org/mockito/Mockito.html) (doc)
- [JUnit in Action, 3rd Ed., Cap. 7, "Coarse-grained testing with stubs," pp. 123-137 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
- [JUnit in Action, 3rd Ed., Cap. 8, "Testing with mock objects" (Mockito, pp. 166-169), pp. 138-170 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
