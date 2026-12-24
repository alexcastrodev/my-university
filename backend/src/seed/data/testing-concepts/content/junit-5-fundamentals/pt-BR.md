---
version: 1.1
updatedAt: 2026-12-24
title: "Fundamentos do JUnit 5"
summary: As anotações do JUnit usadas todos os dias, como testar vários valores e limites e três formas de um teste não rodar sem ninguém avisar.
---
## Objective

O JUnit é a biblioteca que roda testes em Java. Esta lição mostra as poucas anotações que você usa todos os dias e três formas de um teste **não rodar sem ninguém avisar**.

O código é o mesmo no JUnit 5 e no JUnit 6, que é a versão atual e exige Java 17.

## Use Cases

- Testar uma regra com vários valores, incluindo os limites.
- Verificar que um valor inválido é recusado.
- Descobrir por que um teste que você escreveu não aparece no resultado.

## Deep Dive

Rodei tudo com JUnit 6.1 e Maven.

### A base do dia a dia

```java
class CartTest {
  Cart cart;

  @BeforeEach
  void createCart() {
    cart = new Cart();
  }

  @Test
  void startsEmpty() {
    assertEquals(0, cart.total());
  }

  @Test
  void addsPrices() {
    cart.add("pen", 200);
    cart.add("cup", 1500);
    assertEquals(1700, cart.total());
  }

  @Test
  void refusesNegativePrice() {
    var error = assertThrows(IllegalArgumentException.class, () -> cart.add("pen", -1));
    assertEquals("negative price: pen", error.getMessage());
  }
}
```

- O `@Test` marca um teste. A classe e o método não precisam ser `public`.
- O `@BeforeEach` roda antes de **cada** teste.
- O `assertThrows` verifica o erro e o devolve, para você conferir a mensagem.

### Cada teste recebe um objeto novo

O JUnit cria outra instância da classe para cada método. Coloquei um contador em um campo, e ele valia 1 nos dois testes. Por isso, um teste não atrapalha o outro, desde que você não use campos `static`.

O `@BeforeAll` roda só uma vez e precisa ser `static`, porque ainda não existe instância. Se você esquecer, o estrago é grande. No meu teste, **nenhum teste do projeto rodou**:

```text
@BeforeAll method 'void CartTest.createDatabase()' must be static
Tests run: 0
```

### Vários valores: `@ParameterizedTest`

```java
@ParameterizedTest(name = "{0} cents: shipping {1}")
@CsvSource({
    "4999, 1000",
    "5000, 0",
})
void shippingIsFreeFromFiftyOnwards(int total, int shipping) {
  assertEquals(shipping, Shipping.priceFor(total));
}
```

Teste os dois lados de cada limite. Quando um falha, a mensagem mostra qual linha foi. Com uma lista vazia de valores, o teste **falha**, o que é bom.

Para repetir uma classe inteira com vários valores, existe o `@ParameterizedClass`.

### Agrupar com `@Nested`

```java
@Nested
class WithOneProduct {
  @BeforeEach
  void addPen() {
    cart.add("pen", 200);
  }

  @Test
  void removesTheProduct() {
    cart.remove("pen");
    assertEquals(0, cart.total());
  }
}
```

O `@BeforeEach` da classe de fora roda primeiro, e depois o de dentro.

### Várias verificações: `assertAll`

Um `assertEquals` normal para no primeiro erro. O `assertAll` mostra todos:

```text
cart (2 failures)
  expected: <1> but was: <2>
  expected: <a> but was: <b>
```

### Testes que não rodam, em silêncio

Criei cada caso, e o Maven terminou sem nenhum aviso:

| Caso | Solução |
|---|---|
| a classe se chama `CartTests2` ou `CartSpec` | o nome precisa começar com `Test`, ou terminar com `Test`, `Tests` ou `TestCase` |
| uma classe interna `static` sem `@Nested` | acrescente `@Nested` e tire o `static` |
| `import org.junit.Test`, do JUnit 4, com Surefire 3.5 ou mais antigo | use `org.junit.jupiter.api.Test` |

Um método `private`, ou que devolve um valor, também não roda, mas nesse caso o JUnit 6 escreve um aviso.

**A proteção mais simples:** faça cada teste novo falhar uma vez antes de confiar nele.

### Pular um teste

O `@Disabled("motivo")` desliga o teste. O `assumeTrue(condição)` para o teste e o marca como pulado, sem falha. Cuidado: um teste pulado aparece em verde. Se a condição é sempre falsa no CI, o teste nunca roda.

## Trade-offs

- **O `@RepeatedTest(100)` não corrige um teste instável.** Ele ajuda a reproduzi-lo (veja `flaky-tests-causes-and-fixes`).
- **O `@TestFactory` cria testes durante a execução, mas o `@BeforeEach` roda só uma vez para todos eles.** Confirmei com 2 testes dinâmicos e 1 chamada. Prefira o `@ParameterizedTest`.
- **O `assertThrows` aceita subclasses.** O `assertThrows(RuntimeException.class, ...)` passa com quase qualquer erro. Use a classe específica.
- **Para listas e objetos, o AssertJ dá mensagens melhores.** Ele funciona junto com o JUnit.

## Lab

Neste lab você recebe a classe `LoyaltyAccount` **pronta e funcionando**, e uma classe de teste `LoyaltyAccountTest` cheia de métodos que falham de propósito. Não há código de produção para escrever: o seu trabalho é escrever os testes JUnit 5 que provam que a conta se comporta direito. A ideia central é sentir na prática o ciclo de vida e a API principal do JUnit 5: cada teste com um objeto novo, asserts que não escondem falhas, uma tabela de casos que trava os limites e um grupo `@Nested` com setup próprio.

**O cenário**

Uma conta de fidelidade acumula e resgata pontos e expõe um nível (tier) derivado do saldo.

- `LoyaltyAccount`: construtor `LoyaltyAccount(memberId, startingPoints)` que rejeita id em branco e pontos negativos.
- `earn(amount)` e `redeem(amount)`: ambos rejeitam valor não positivo com `IllegalArgumentException`, e `redeem` lança `IllegalStateException` se faltar saldo.
- `tier()`: BRONZE abaixo de 500, SILVER de 500 a 999, GOLD a partir de 1000.
- `LoyaltyAccountTest`: cada método já traz um comentário TODO dizendo exatamente o que checar.

Leia as regras de `earn`, `redeem` e `tier` antes de testar: são métodos novos com regras próprias, e copiar o artigo não basta.

**O que você vai fazer, passo a passo**

1. **Dar uma conta nova a cada teste (TODO-00).** No `@BeforeEach`, atribua `new LoyaltyAccount("M-1", 100)` a `account`. Precisa rodar antes de CADA teste, não uma vez só, porque a conta é mutável e uma instância compartilhada deixaria o `earn`/`redeem` de um teste vazar para o saldo do próximo.
2. **Testar o acúmulo de pontos (TODO-01).** Chame `earn(150)` e confira que `getPoints()` agora é 250.
3. **Testar a rejeição de valores inválidos (TODO-02).** `earn(0)` e `earn(-5)` devem lançar `IllegalArgumentException`. Verifique os dois num único `assertAll()` com `assertThrows`, para que a falha de um não esconda a do outro.
4. **Travar os limites do tier (TODO-03).** Adicione um `@CsvSource` com linhas "pontos, tier esperado" cobrindo o valor logo abaixo e o valor exato de cada fronteira (499 e 500, 999 e 1000). Se errar uma borda, o teste deixa passar um bug.
5. **Agrupar o resgate num `@Nested` (TODO-04).** Dentro de `WhenRedeemingPoints`, escreva um `@BeforeEach` que faz `account.earn(200)` (a conta fica com 300, porque o `@BeforeEach` externo já deu 100) e três testes: `redeem(100)` deixa 200 pontos, `redeem(1000)` lança `IllegalStateException` e `redeem(0)` lança `IllegalArgumentException`.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar por que o `@BeforeEach` externo também roda para os testes do `@Nested`, e por que testar só o meio de cada faixa de tier deixaria passar um `>` no lugar de `>=`.

**Desafios opcionais**

- **TODO-05:** escreva um método `@TestFactory` que devolve `Stream<DynamicTest>` e gera as checagens de `tier()` em tempo de execução, em vez de métodos `@Test` separados.

**Pré-requisitos:** sintaxe básica de Java e ler `LoyaltyAccount` em `src/main/java` antes de escrever qualquer teste.

**Como rodar:** clone o repositório, entre em `testing-concepts/junit-5-fundamentals` e rode `mvn test` (ou, da raiz, `mvn -pl testing-concepts/junit-5-fundamentals test`). Os métodos começam com `fail("TODO-NN: not implemented yet")`, então a lista de testes vermelhos é o seu checklist.

## Documentation Links

- [JUnit 5 User Guide](https://docs.junit.org/current/user-guide/) (doc)
- [JUnit 5 Jupiter API: Assertions](https://junit.org/junit5/docs/current/api/org.junit.jupiter.api/org/junit/jupiter/api/Assertions.html) (doc)
- [JUnit in Action, 3rd Ed., Cap. 2, "Exploring core JUnit," pp. 15-46 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
