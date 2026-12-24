---
version: 1.1
updatedAt: 2026-12-24
title: "Princípios de Teste de Software"
summary: As ideias básicas de testes: os tipos de teste, como escolher os valores que acham erros e o que torna um teste confiável.
---
## Objective

Um teste é um código que roda o seu código e compara o resultado com o que você esperava. Esta lição apresenta as ideias básicas: os tipos de teste, como escolher os valores e o que torna um teste confiável. É o ponto de partida desta trilha.

## Use Cases

- Escrever os primeiros testes de um projeto.
- Escolher quais valores testar, sem testar todos.
- Entender os nomes que o time usa: unitário, de integração, de aceitação.

## Deep Dive

### Como é um teste

A regra: pedidos **a partir de** 100,00 têm frete grátis. Os outros pagam 15,00. Os valores estão em centavos.

```java
@Test
void smallOrderPaysShipping() {
  int price = shipping(5_000);

  assertEquals(1_500, price);
}
```

Ele prepara, executa e compara. Se alguém quebrar a regra amanhã, o teste falha e avisa você antes do cliente.

### Escolha os valores no limite

Este código tem um erro:

```java
static int shipping(int cents) {
  return cents > 10_000 ? 0 : 1_500;   // deveria ser >=
}
```

Um pedido de exatamente 100,00 paga frete. Tentei achar o erro de duas formas:

| Valores | Achou o erro |
|---|---|
| 100 valores ao acaso, de 0 a 200,00 | em **6** de 1.000 tentativas |
| 3 valores: 99,99, 100,00 e 100,01 | **sempre** |

Os erros moram nos limites: `>` no lugar de `>=`, uma lista vazia, o último dia do mês. Para cada regra, teste **logo antes, exatamente em e logo depois**:

```java
@ParameterizedTest
@CsvSource({
    " 9999, 1500",
    "10000,    0",
    "10001,    0"
})
void ordersFrom100HaveFreeShipping(int total, int expected) {
  assertEquals(expected, shipping(total));
}
```

E, para o resto, um exemplo de cada grupo basta: um pedido pequeno, um pedido grande, um valor negativo.

### Duas formas de procurar casos

- **Por fora (caixa-preta):** você lê a regra e não olha o código. Isso acha o que **falta** no código.
- **Por dentro (caixa-branca):** você olha o código e testa cada caminho. Isso acha erros em casos que a regra não mencionou.

Comece por fora. Depois, veja na cobertura quais caminhos ficaram sem teste (veja `test-coverage-and-its-limits`).

### Os tipos de teste

| Tipo | O que roda | Pergunta |
|---|---|---|
| **unitário** | uma parte pequena, na memória | esta regra está certa? |
| **de integração** | o seu código com um banco real ou outro sistema | as partes se encaixam? |
| **de sistema** | a aplicação inteira | o caminho completo funciona? |
| **de aceitação** | a aplicação inteira, do ponto de vista do cliente | é isto que foi pedido? |

Quantos ter de cada um é o assunto de `test-pyramid-strategy`.

### O que torna um teste confiável

- **Ele dá o mesmo resultado sempre.** Não depende da hora, da ordem nem da internet.
- **Ele é independente.** Roda sozinho e não precisa de outro antes dele.
- **Ele falha quando o código está errado.** Quebre o código de propósito e veja se o teste percebe.

Um teste que falha de vez em quando é pior do que nenhum: o time aprende a ignorá-lo.

## Trade-offs

- **Testes mostram erros, mas não provam que eles não existem.** Eles só provam os casos em que você pensou.
- **Cada teste é código para manter.** Comece pelo que custaria mais se quebrasse: dinheiro, acesso, dados.
- **Os nomes mudam de um time para outro.** O que importa é combinar o que cada um roda e quanto tempo pode levar.

## Documentation Links

- [JUnit 5 User Guide](https://docs.junit.org/current/user-guide/) (doc)
- [Selenium: site oficial](https://www.selenium.dev) (doc)
- [JUnit in Action, 3rd Ed., Cap. 5, "Software testing principles," pp. 87-98 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
