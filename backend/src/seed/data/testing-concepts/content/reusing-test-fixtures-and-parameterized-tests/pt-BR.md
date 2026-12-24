---
version: 1.1
updatedAt: 2026-12-24
title: "Reutilizando Fixtures de Teste, Testes Parametrizados e Bibliotecas de Asserção"
summary: Como preparar os dados de um teste com métodos pequenos em vez de @BeforeEach, testar muitos valores com o JUnit e escrever asserções cuja mensagem diz o que deu errado.
---
## Objective

Um teste precisa de dados antes de começar: um produto, um estoque, um cliente. Quando essa preparação cresce, há duas tentações, copiá-la ou escondê-la no `@BeforeEach`. Esta lição mostra um terceiro caminho, que mantém o teste legível, e como testar muitos valores sem copiar o teste.

## Use Cases

- Reduzir testes com 20 linhas de preparação.
- Testar os limites de uma regra: 29, 30 e 31 dias.
- Fazer a mensagem de uma falha dizer o que deu errado.

## Deep Dive

Rodei tudo com JUnit 6.1 e AssertJ 3.27.

### Um método que cria os dados

```java
class OrderTest {
  @Test
  void removesFromStock() {
    var stock = stockWith("PEN", 10);

    boolean accepted = new Order(stock).place("PEN", 4);

    assertThat(accepted).isTrue();
    assertThat(stock.quantityOf("PEN")).isEqualTo(6);
  }

  @Test
  void refusesMoreThanTheStock() {
    var stock = stockWith("PEN", 3);

    boolean accepted = new Order(stock).place("PEN", 4);

    assertThat(accepted).isFalse();
    assertThat(stock.quantityOf("PEN")).isEqualTo(3);
  }

  static Stock stockWith(String product, int quantity) {
    var stock = new Stock();
    stock.add(product, quantity);
    return stock;
  }
}
```

O número que importa, `10` ou `3`, está no próprio teste. Quem lê não precisa procurá-lo em outro lugar.

Com o estoque em um `@BeforeEach`, as mesmas 10 unidades serviriam a todos os testes. Mudá-las para corrigir um teste quebraria outros.

**Use o `@BeforeEach` para o que não é importante para o resultado,** como limpar uma tabela ou criar um cliente HTTP.

Para objetos com muitos campos, o método deve pedir só os que o teste usa: `customer("Ana")`, e não os dez campos.

### Muitos valores: `@CsvSource`

```java
@ParameterizedTest
@CsvSource({
    "2026-03-01, 2026-03-31, true",
    "2026-03-01, 2026-04-01, false",
    "2026-03-01, 2026-03-01, true",
})
void acceptsReturnsUpToThirtyDays(LocalDate purchase, LocalDate today, boolean accepted) {
  assertThat(Returns.accepts(purchase, today)).isEqualTo(accepted);
}
```

O JUnit converte o texto em `LocalDate`, `Duration`, `BigDecimal`, `enum` e outros. Testei todos esses.

Repare que `today` é um parâmetro. Um teste que usa `LocalDate.now()` depende do dia em que roda, e um dia ele falha sem nenhuma mudança no código.

Três detalhes do CSV:

| Texto | Valor |
|---|---|
| `''` | texto vazio |
| nada entre as vírgulas | `null` |
| `' a '` | mantém os espaços |

### Valores que não cabem em texto: `@MethodSource`

```java
static Stream<Arguments> orders() {
  return Stream.of(
      argumentSet("empty order", List.of(), 0),
      argumentSet("two products", List.of(200, 1500), 1700));
}

@ParameterizedTest
@MethodSource("orders")
void addsThePrices(List<Integer> prices, int total) {
  assertThat(Order.total(prices)).isEqualTo(total);
}
```

O `argumentSet` dá um nome a cada caso, e ele aparece no relatório. Existe desde o JUnit 5.11.

Para valores vazios, há o `@NullAndEmptySource`. Para todos os valores de um `enum`, o `@EnumSource`.

### A asserção decide a mensagem

O mesmo erro, de várias formas:

| Asserção | Mensagem |
|---|---|
| `assertEquals(result, 30)`, com a ordem trocada | `expected: <40> but was: <30>` (**errada**) |
| `assertThat(result).isEqualTo(30)` | `expected: 30 but was: 40` |
| `assertThat(list.contains(3)).isTrue()` | `Expecting value to be true but was false` |
| `assertThat(list).contains(3)` | `Expecting [1, 2] to contain: [3]` |

E duas armadilhas do AssertJ:

- **O `assertThat(result)` sozinho não verifica nada,** e o teste passa. Eu confirmei.
- O `as("total")` precisa vir **antes** do `isEqualTo`. Depois dele, o texto não aparece.

Para dinheiro, use `isEqualByComparingTo("2.5")`. Com `isEqualTo`, `2.50` e `2.5` são diferentes.

## Trade-offs

- **Não coloque `if` dentro de um teste parametrizado.** Se dois grupos de valores precisam de verificações diferentes, são dois testes.
- **Repetição em testes nem sempre é ruim.** Dois testes parecidos e claros são melhores do que um genérico difícil de ler.
- **Evite uma classe base com dados para todos os testes.** Ela vira um lugar que ninguém tem coragem de mudar. Reserve-a para infraestrutura, como o banco.

## Lab

Neste lab você recebe `Order` e `Inventory` **prontos e funcionando**. Seu trabalho é testá-los aplicando duas ideias do artigo: reaproveitar fixtures com métodos de fábrica privados em vez de campos compartilhados num `@BeforeEach`, e juntar testes de fronteira quase idênticos em `@ParameterizedTest`s. A ideia central é sentir por que um `Inventory` mutável não pode ser um campo da classe de teste, e quando `@CsvSource` basta e quando só `@MethodSource` resolve.

**O cenário**

Um pedido consome estoque e carrega duas regras puras de negócio.

- `Inventory`: estoque por SKU, mutável de propósito (`addStock`, `quantityOf`, `remove`). `remove` devolve `false` e deixa o estoque intacto se não há unidades suficientes, nunca decrementa pela metade.
- `Order.place(sku, quantity)`: devolve o resultado do `remove` do inventário.
- `Order.shippingFeeCents(total)`: frete grátis (0) a partir de 5000, 499 de 2000 até menos de 5000, e 999 abaixo disso.
- `Order.isWithinReturnWindow(purchaseDate, today)`: devolução até 30 dias depois da compra, inclusive.
- `OrderTest`: NÃO tem `@BeforeEach` nem campos `Inventory`/`Order` compartilhados, de propósito. Um campo compartilhado deixaria o `place()` de um teste mudar o estoque inicial de todos os outros.

**O que você vai fazer, passo a passo**

1. **Escrever a fábrica (TODO-00).** Em `createInventoryWithStock(sku, quantity)`, crie um `Inventory` novo, chame `addStock(sku, quantity)` uma vez e devolva. É o padrão Object Mother: cada teste chama a fábrica e ganha o seu próprio objeto.
2. **Pedido que dá certo (TODO-01).** Com `createInventoryWithStock("SKU-1", 10)`, monte `new Order(inventory)`, chame `place("SKU-1", 5)`, confira `true` e que `inventory.quantityOf("SKU-1")` agora é 5.
3. **Pedido que falha (TODO-02).** Com só 3 unidades, `place("SKU-1", 5)` devolve `false` e o estoque continua 3: um pedido recusado não pode decrementar parcialmente. É um `Inventory` novo, que o teste anterior não afetou.
4. **Frete por faixas (TODO-03).** Adicione um `@CsvSource` com linhas `orderTotalCents, expectedFeeCents` que travem as faixas, cobrindo o valor logo abaixo e o valor exato de cada fronteira (1999 e 2000, 4999 e 5000).
5. **Janela de devolução (TODO-04 e TODO-05).** Adicione `@MethodSource("returnWindowCases")` ao teste e implemente `returnWindowCases()` devolvendo um `Stream<Arguments>` de triplas `(purchaseDate, today, expected)` construídas com `LocalDate.now()`: 30 dias depois da compra (dentro, `true`), 31 dias depois (fora, `false`) e no próprio dia da compra (`true`). Como a aritmética com `LocalDate.now()` não é constante de compilação, aqui `@CsvSource` ou `@ValueSource` não servem.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar o que daria errado se `Inventory` fosse um campo compartilhado e por que o teste da janela de devolução precisa de `@MethodSource`.

**Desafios opcionais**

- **TODO-06:** reescreva os asserts de `placeSucceedsWhenEnoughInventory` com o `assertThat(...).isEqualTo(...)` e `isTrue()` fluentes do AssertJ no lugar de `assertEquals`/`assertTrue`, e compare como a frase "sujeito, ação, objeto" lê contra os argumentos posicionais esperado/atual.

**Pré-requisitos:** fundamentos de JUnit 5 (`@Test`, `@ParameterizedTest`, `assertEquals`) e ler `Order` e `Inventory` em `src/main/java`.

**Como rodar:** clone o repositório, entre em `testing-concepts/reusing-test-fixtures-and-parameterized-tests` e rode `mvn test` (ou, da raiz, `mvn -pl testing-concepts/reusing-test-fixtures-and-parameterized-tests test`). A fábrica e o `returnWindowCases()` lançam `UnsupportedOperationException` e os outros testes começam com `fail("TODO-NN: not implemented yet")`, então os testes vermelhos são o seu checklist.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020), Capítulo 3 "The anatomy of a unit test", Seções 3.3, 3.5-3.6, pp. 50-63 (book)
- [JUnit 5 User Guide: Testes Parametrizados](https://junit.org/junit5/docs/current/user-guide/#writing-tests-parameterized-tests) (doc)
- [AssertJ: asserções fluentes para Java](https://assertj.github.io/doc/) (doc)
