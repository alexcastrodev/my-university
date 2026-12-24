---
version: 1.1
updatedAt: 2026-12-24
title: "Os Quatro Pilares de um Bom Teste Unitário"
summary: Quatro perguntas para decidir se um teste vale a pena e um experimento que mostra quais tipos de teste encontram erros reais e quais só quebram quando você refatora.
---
## Objective

Alguns testes encontram erros. Outros só quebram quando você reorganiza o código, sem nenhum erro real. Esta lição compara quatro formas de testar a mesma classe e dá quatro perguntas para decidir se um teste vale a pena. As quatro perguntas vêm do livro *Unit Testing*, de Vladimir Khorikov.

## Use Cases

- Decidir se um teste antigo deve ser corrigido ou apagado.
- Entender por que cada refatoração quebra dezenas de testes.
- Explicar em uma revisão por que um teste com muitos mocks protege pouco.

## Deep Dive

### As quatro perguntas

| Pergunta | Um mau sinal |
|---|---|
| Ele encontra erros? (*proteção contra regressões*) | ele testa um getter |
| Ele sobrevive a uma refatoração? (*resistência à refatoração*) | ele quebra quando você renomeia ou divide um método |
| Ele é rápido? (*feedback rápido*) | ninguém o roda antes do commit |
| Ele é fácil de ler? (*manutenibilidade*) | 40 linhas de preparação |

A segunda é a mais esquecida. Quando os testes falham sem um erro, o time aprende a ignorá-los, e um dia ignora um de verdade.

### O experimento

Uma classe soma preços, dá 10% de desconto a partir de 10.000 e pede os impostos a outra classe. Testei pelo resultado:

```java
@Test
void appliesDiscountAndTaxes() {
  var checkout = new Checkout(new RealTaxes());

  int total = checkout.total(List.of(new Item("desk", 6000), new Item("chair", 4000)));

  assertEquals(10800, total);
}
```

E com um mock:

```java
@Test
void asksForTheTaxes() {
  Taxes taxes = mock(Taxes.class);
  when(taxes.on(9000)).thenReturn(1800);

  int total = new Checkout(taxes).total(List.of(new Item("desk", 6000), new Item("chair", 4000)));

  assertEquals(10800, total);
  verify(taxes).on(9000);
}
```

Também testei o método privado por reflexão, e um getter. Depois mudei a classe de três formas e rodei tudo com JUnit 6.1:

| Mudança | Pelo resultado | Com mock | Método privado | Getter |
|---|---|---|---|---|
| refatoração, **sem nenhum erro** | passa | **falha** | **falha** | passa |
| erro no limite do desconto | **falha** | **falha** | **falha** | passa |
| erro na classe de impostos | **falha** | passa | passa | passa |

O comportamento certo é: passar na primeira linha e falhar nas outras duas. **Só o primeiro teste faz isso.**

- O mock falhou na refatoração porque a classe passou a calcular o imposto de cada item. O total era o mesmo.
- O mock não viu o erro nos impostos, porque a classe real não estava lá.
- O getter nunca falha. Ele não protege nada.

### Ele também foi rápido

Mil execuções do teste pelo resultado levaram 1,2 milissegundo. Usar a classe real não foi mais lento: ela não acessa rede nem banco.

### E os testes que usam banco ou rede?

Eles encontram mais erros e são mais lentos. Não dá para ter o máximo dos quatro em um teste só. Uma boa divisão:

- **Muitos testes rápidos** para as regras.
- **Alguns com um banco real,** para as consultas e os caminhos principais (veja `test-pyramid-strategy`).

A única coisa de que você não deve abrir mão é sobreviver a uma refatoração.

## Trade-offs

- **Apague sem culpa um teste que nunca falha por um bom motivo.** Ele custa leitura e manutenção.
- **Um teste que falha com uma refatoração deve ser reescrito,** e não só ajustado para passar.
- **Mocks continuam certos nas bordas,** como enviar um e-mail ou cobrar um cartão (veja `observable-behavior-and-mock-fragility`).

## Lab

Neste lab você recebe a classe `Invoice` **pronta e funcionando** e uma classe de teste com métodos que falham de propósito. Não há código de produção para escrever: o seu trabalho é escrever testes que mirem, cada um, um dos quatro pilares do artigo (proteção contra regressões, resistência a refatoração, feedback rápido e manutenibilidade). A ideia central é sentir que todo teste pedido aqui poderia "só passar" se fosse escrito com descuido, e que o que importa é COMO você faz o assert, não apenas O QUE você confere.

**O cenário**

Uma fatura soma itens e aplica um desconto por volume.

- `LineItem`: um record com `name`, `quantity` e `unitPrice`. `lineTotal()` é preço vezes quantidade.
- `Invoice`: `total()` soma os itens, aplica 10% de desconto quando o subtotal chega a 100.00 (limite inclusive) e arredonda para 2 casas. `itemCount()` só delega para `items.size()`.
- A soma dos itens acontece num método `computeSubtotal()` **privado**, e isso é de propósito: o teste precisa passar por `total()`.
- `InvoiceTest`: cada método traz um TODO com o pilar que ele deve demonstrar.

**O que você vai fazer, passo a passo**

1. **Proteger contra regressões (TODO-00).** Monte uma `Invoice` com um único `LineItem("Widget", 3, new BigDecimal("40.00"))`, subtotal 120.00, acima do limite. Confira que `total()` é um `BigDecimal("108.00")` HARDCODED, calculado por você à mão. Se você re-derivasse o esperado com a fórmula do próprio `Invoice`, o teste copiaria o bug junto e não pegaria nada.
2. **O caso de fronteira abaixo do limite (TODO-01).** Um único item de exatamente 99.99, logo abaixo de 100.00. `total()` deve ser `BigDecimal("99.99")`, sem desconto.
3. **Resistir a refatoração (TODO-02).** Use TRÊS itens que somam EXATAMENTE 100.00 (por exemplo 50.00 + 30.00 + 20.00, quantidade 1 cada) e confira que `total()` é `BigDecimal("90.00")`. Faça o assert SÓ por `total()`: não referencie `computeSubtotal()` e não crie um getter para o subtotal. Assim o teste continua passando se o método privado for renomeado, inlinado ou reescrito.
4. **Manter barato (TODO-03).** Uma `Invoice` com `List.of()` e `total()` igual a `BigDecimal("0.00")`, sem nenhum setup além da lista vazia. É esse tipo de teste que continua fácil de ler e de manter quando a classe cresce.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar qual pilar cada teste ganha e qual ele sacrifica, e por que o teste do passo 3 sobreviveria a uma reescrita de `computeSubtotal()` enquanto um teste que dependesse dele quebraria.

**Desafios opcionais**

- **TODO-04:** escreva um teste para `itemCount()` com três itens quaisquer e compare quão pouco ele protege contra regressões em relação ao TODO-00, embora seja igualmente rápido e igualmente resistente a refatoração.

**Pré-requisitos:** fundamentos de JUnit 5 (`@Test`, `assertEquals`) e ler `Invoice` e `LineItem` em `src/main/java`, reparando que a soma acontece num método privado.

**Como rodar:** clone o repositório, entre em `testing-concepts/four-pillars-of-a-good-unit-test` e rode `mvn test` (ou, da raiz, `mvn -pl testing-concepts/four-pillars-of-a-good-unit-test test`). Os métodos de teste começam com `fail("TODO-NN: not implemented yet")`, então os testes vermelhos são o seu checklist.

## Documentation Links

- Vladimir Khorikov, *Unit Testing Principles, Practices, and Patterns* (Manning, 2020), Capítulo 4 "The Four Pillars of a Good Unit Test", pp. 67-86 (book)
- [JUnit 5 User Guide](https://docs.junit.org/current/user-guide/) (doc)
