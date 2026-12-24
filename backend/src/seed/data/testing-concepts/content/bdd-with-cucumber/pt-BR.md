---
version: 1.1
updatedAt: 2026-12-24
title: "BDD com Cucumber"
summary: Como transformar exemplos combinados com o negócio em testes com Cucumber e JUnit 6, o que acontece quando algo está errado e quando não usar.
---
## Objective

No BDD, o time combina o comportamento com **exemplos** antes de programar. O Cucumber transforma esses exemplos, escritos em linguagem comum, em testes. Esta lição mostra como montá-lo com o JUnit 6, o que acontece quando algo está errado e quando **não** vale a pena usar.

## Use Cases

- Combinar uma regra com quem conhece o negócio.
- Ter exemplos que pessoas que não programam conseguem ler.
- Decidir entre o Cucumber e um teste comum.

## Deep Dive

Rodei tudo com Cucumber 8.1 e JUnit 6.1.

### A conversa vem primeiro

A parte mais útil do BDD não precisa de ferramenta. Antes de programar, peça exemplos: "e se o cupom venceu?", "e se houver dois?". As perguntas sem resposta aparecem agora, e não em produção.

### O exemplo vira um arquivo

Em `src/test/resources/features/coupons.feature`:

```gherkin
Feature: Coupons

  Scenario: A valid coupon gives 10% off
    Given a cart with 1000 cents
    When the customer uses the coupon "TEN"
    Then the total is 900 cents
```

`Given` é a situação, `When` é a ação, `Then` é o resultado. O Cucumber também aceita as palavras em português (`Dado`, `Quando`, `Então`), com `# language: pt` na primeira linha.

### Cada frase chama um método

```java
public class CouponSteps {
  private int total;

  @Given("a cart with {int} cents")
  public void aCart(int cents) {
    total = cents;
  }

  @When("the customer uses the coupon {string}")
  public void usesTheCoupon(String coupon) {
    total = Coupons.apply(coupon, total);
  }

  @Then("the total is {int} cents")
  public void theTotalIs(int expected) {
    assertEquals(expected, total);
  }
}
```

O `{int}` e o `{string}` pegam os valores da frase. A classe que roda tudo fica no mesmo pacote:

```java
@Suite
@IncludeEngines("cucumber")
@SelectPackages("features")
class CucumberTest {}
```

Dependências: `cucumber-java`, `cucumber-junit-platform-engine` e `junit-platform-suite`.

### Vários exemplos da mesma regra

```gherkin
  Scenario Outline: Coupons
    Given a cart with <before> cents
    When the customer uses the coupon "<coupon>"
    Then the total is <after> cents

    Examples:
      | before | coupon | after |
      | 1000   | TEN    | 900   |
      | 1000   | WRONG  | 1000  |
```

### O que acontece quando algo está errado

| Situação | Resultado |
|---|---|
| uma frase sem método (`the client` no lugar de `the customer`) | falha e mostra o código do método que falta |
| um método que lança `PendingException` | falha |
| pasta errada no `@SelectPackages` | falha: `NoTestsDiscoveredException` |
| um campo `static` na classe dos passos | **o valor passa de um cenário para outro** |

O Cucumber cria um objeto novo para cada cenário, então campos comuns começam limpos. O `static` não.

### Escreva o comportamento, não os cliques

```gherkin
# ruim: quebra quando a tela muda
When I click on the field "coupon" and type "TEN" and click on "Apply"

# bom
When the customer uses the coupon "TEN"
```

### Quando não usar

Se só programadores leem os arquivos, um teste com JUnit e um bom nome diz a mesma coisa, com um arquivo a menos e com a ajuda da IDE. Use o Cucumber quando alguém do negócio lê ou escreve os exemplos **de verdade**.

## Trade-offs

- **É uma camada a mais para manter:** a frase e o método. Poucos cenários, das regras importantes.
- **As combinações ficam em testes unitários.** 40 linhas de `Examples` com a aplicação completa são lentas.
- **Você pode ter os exemplos sem a ferramenta.** Uma tabela na tarefa e um `@ParameterizedTest` resolvem muitos casos.

## Documentation Links

- [Cucumber: documentação oficial](https://cucumber.io/docs/cucumber/) (doc)
- [Gherkin reference: documentação do Cucumber](https://cucumber.io/docs/gherkin/reference/) (doc)
- [`cucumber-junit-platform-engine` (integração com JUnit 5): GitHub](https://github.com/cucumber/cucumber-jvm/blob/main/cucumber-junit-platform-engine/README.md) (doc)
- [JUnit in Action, 3rd Ed., Cap. 21, "Behavior-driven development with JUnit 5," pp. 437-470 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
