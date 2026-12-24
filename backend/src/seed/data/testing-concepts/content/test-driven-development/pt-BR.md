---
version: 1.1
updatedAt: 2026-12-24
title: "Desenvolvimento Orientado a Testes"
summary: Um exemplo completo de escrever o teste antes do código, por que é importante vê-lo falhar e como usar isso em bugs e em código antigo.
---
## Objective

No TDD, você escreve o teste **antes** do código, em passos bem pequenos. A vantagem não é só ter testes: é ter certeza de que cada teste pode falhar e pensar em como usar o código antes de escrevê-lo. Esta lição faz um exemplo completo, com as mensagens reais.

## Use Cases

- Escrever um cálculo com muitas regras.
- Corrigir um bug e garantir que ele não volta.
- Mudar um código antigo que não tem testes.

## Deep Dive

### O ciclo

1. **Vermelho:** escreva um teste pequeno e **veja-o falhar**.
2. **Verde:** escreva o código mais simples que o faça passar.
3. **Limpeza:** melhore o código, com os testes passando.

Cada rodada leva poucos minutos.

### Um exemplo: dividir uma conta

Dividir um valor em centavos entre várias pessoas.

**Rodada 1.** O caso mais simples:

```java
@Test
void splitsAnExactValue() {
  assertEquals(List.of(50, 50), split(100, 2));
}
```

O código mais simples que passa é `total / people` para cada um.

**Rodada 2.** E se a divisão não for exata?

```java
@Test
void doesNotLoseCents() {
  assertEquals(List.of(34, 33, 33), split(100, 3));
}
```

Rodei, e falhou:

```
expected: <[34, 33, 33]> but was: <[33, 33, 33]>
```

Um centavo sumiu. O teste achou isso antes de o código chegar a alguém. Agora a correção:

```java
static List<Integer> split(int total, int people) {
  var parts = new ArrayList<Integer>();
  for (int i = 0; i < people; i++) {
    parts.add(total / people + (i < total % people ? 1 : 0));
  }
  return parts;
}
```

**Rodada 3.** E se não houver ninguém? O código devolveu uma lista vazia, e o dinheiro sumiu sem um erro. Um teste novo, `assertThrows(IllegalArgumentException.class, () -> split(100, 0))`, falha, e então vem a validação.

### Por que ver a falha importa

Um teste que já nasceu passando pode não testar nada. Em `test-quality-and-testable-code`, o `assertThat(total)` sem uma comparação passou com qualquer valor. Quem viu o teste no vermelho sabe que ele funciona.

E leia a mensagem: ele precisa falhar **pelo motivo esperado**. Um erro de compilação ou uma `NullPointerException` na preparação não conta.

### Para corrigir um bug

Este é o melhor lugar para começar com TDD, mesmo em um projeto sem testes:

1. Escreva um teste que reproduz o bug. Ele falha.
2. Corrija o código. Ele passa.
3. O bug não volta sem que alguém perceba.

### Em um código antigo sem testes

Você não sabe o que é o correto, mas sabe o que o código **faz hoje**. Escreva um teste com um valor esperado qualquer, veja o resultado real na mensagem e copie-o para o teste. Faça isso com alguns casos variados. Agora você pode mudar a estrutura e perceber se algo mudou.

## Trade-offs

- **Não serve para explorar.** Se você ainda não sabe o que construir, faça um rascunho sem testes, aprenda com ele e descarte-o. Depois comece com TDD.
- **Funciona melhor com regras e cálculos.** Para uma tela ou uma configuração, testar depois é comum.
- **Não pule a limpeza.** Só vermelho e verde produzem um código que funciona e é difícil de mudar.

## Documentation Links

- [Test-Driven Development: Martin Fowler](https://martinfowler.com/bliki/TestDrivenDevelopment.html) (doc)
- [JUnit 5 User Guide: Escrevendo Testes](https://docs.junit.org/current/user-guide/#writing-tests) (doc)
- [JUnit in Action, 3rd Ed., Cap. 20, "Test-driven development with JUnit 5," pp. 405-436 (Manning)](https://www.manning.com/books/junit-in-action-third-edition) (doc)
