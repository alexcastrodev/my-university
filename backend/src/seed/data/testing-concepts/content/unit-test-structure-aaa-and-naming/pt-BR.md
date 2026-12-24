---
version: 1.1
updatedAt: 2026-12-24
title: "Estruturando e Nomeando Testes Unitários: AAA e Nomes em Inglês Simples"
summary: Como organizar um teste em três partes, o que cada parte revela sobre o seu código e como escolher um nome que explica a falha.
---
## Objective

Quem lê um teste quer saber três coisas: qual era a situação, o que aconteceu e o que era esperado. Esta lição mostra como organizar um teste nessas três partes e como dar a ele um nome que explica a falha sem abrir o arquivo.

## Use Cases

- Escrever testes que o time inteiro lê rápido.
- Entender uma falha no CI só pelo nome.
- Perceber que um teste, ou a própria classe, faz coisas demais.

## Deep Dive

### Três partes, separadas por uma linha em branco

```java
@Test
void refusesADeliveryInThePast() {
  var today = LocalDate.of(2026, 12, 24);
  var delivery = new Delivery(today.minusDays(1));

  boolean accepted = delivery.isAcceptedOn(today);

  assertFalse(accepted);
}
```

1. **Prepare** a situação.
2. **Aja,** com uma chamada.
3. **Verifique** o resultado.

Em inglês, isso é conhecido como *Arrange, Act, Assert*, ou *Given, When, Then*. Você não precisa escrever essas palavras como comentários se as linhas em branco estão lá.

### O que cada parte revela

| Você percebe | Provavelmente significa |
|---|---|
| a preparação é longa | a classe depende de coisas demais, ou falta um método de criação (`reusing-test-fixtures-and-parameterized-tests`) |
| a ação tem duas linhas | a classe obriga quem a usa a lembrar da segunda chamada |
| age, verifica, age, verifica | há dois testes aqui |
| `if` ou `for` | há dois testes, ou um parametrizado |

A segunda linha merece atenção:

```java
boolean sold = customer.buy(stock, "pen", 5);
stock.remove("pen", 5);
```

Se alguém esquece a segunda linha, o estoque fica errado. O teste não criou o problema: ele o mostrou. A correção é na classe, com um método que faz as duas coisas.

### Vários `assert` não são um problema

Um teste deve verificar **um comportamento**, e isso pode exigir várias verificações: a compra foi aceita, o estoque caiu e o total está certo. Use o `assertAll` para ver todas as falhas juntas.

### Nomes que explicam

Compare em uma lista de falhas:

| Nome | O que ele diz |
|---|---|
| `testDelivery2` | nada |
| `isAcceptedOn_pastDate_returnsFalse` | o método, que pode mudar de nome |
| `refusesADeliveryInThePast` | a regra que quebrou |

Três sugestões:

- Descreva a regra, como você explicaria a alguém que não programa.
- Não coloque o nome do método. Ele muda, e o nome do teste fica velho.
- Evite "should" e "correctly". O `calculatesCorrectly` não diz o que é correto.

Se você prefere palavras separadas por `_`, o JUnit as troca por espaços no relatório:

```java
@DisplayNameGeneration(DisplayNameGenerator.ReplaceUnderscores.class)
class DeliveryTest {
  @Test
  void refuses_a_delivery_in_the_past() { }
}
```

Com isso, o meu relatório mostrou `refuses a delivery in the past`.

## Trade-offs

- **Testes de integração podem ter mais de um passo.** Criar, mudar e apagar no mesmo teste economiza tempo quando cada preparação é lenta. Em testes rápidos, separe.
- **A consistência vale mais do que o estilo ideal.** Em um projeto existente, siga o estilo já usado e melhore aos poucos.
- **Não force as três partes em testes de uma linha.** O `assertEquals(3, sum(1, 2))` já é claro.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020), Capítulo 3 "The anatomy of a unit test", Seções 3.1, 3.4, pp. 41-48, 54-58 (book)
- [JUnit 5 User Guide: Escrevendo Testes](https://junit.org/junit5/docs/current/user-guide/#writing-tests) (doc)
- [AssertJ: asserções fluentes para Java](https://assertj.github.io/doc/) (doc)
