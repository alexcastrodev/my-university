---
version: 1.1
updatedAt: 2026-12-24
title: "Teste Baseado em Saída, em Estado, e em Comunicação"
summary: Um teste pode verificar o resultado, o estado ou uma chamada a outro objeto: quando usar cada um e como precisar de menos mocks.
---
## Objective

Um teste pode verificar três coisas: o valor que um método **devolve**, o **estado** do objeto depois ou uma **chamada** a outro objeto. Esta lição mostra as três e uma ordem de preferência simples: resultado, estado e, só no fim, a chamada.

## Use Cases

- Escolher o que verificar em um teste novo.
- Reduzir a quantidade de `verify` em um projeto.
- Mudar um método para que ele fique mais fácil de testar.

## Deep Dive

Rodei os exemplos com JUnit 6.1 e Mockito 5.25.

### 1. Pelo resultado

```java
@Test
void addsTheShipping() {
  assertEquals(5990, Prices.withShipping(4991));
}
```

Entra um valor, sai outro. Não há nada para preparar nem para limpar. É o teste mais fácil de ler e o que menos quebra.

Funciona quando o método não muda nada fora dele.

### 2. Pelo estado

```java
@Test
void addsTheProductToTheCart() {
  var cart = new Cart();

  cart.add("pen");

  assertEquals(List.of("pen"), cart.products());
}
```

O método muda o objeto, e o teste pergunta como ele ficou. Use os mesmos métodos que o resto da aplicação usa. Se a única forma de ver é um getter criado para o teste, procure outro efeito: depois de adicionar, o total muda?

Com um repositório, o estado está no banco: salve, leia e compare.

### 3. Pela chamada

```java
@Test
void sendsTheReceipt() {
  var mailer = mock(Mailer.class);

  new Receipts(mailer).send("ana@example.com", 1700);

  verify(mailer).send("ana@example.com", "Total: 1700");
}
```

O efeito está fora da aplicação, e não há valor para olhar. A chamada em si é o resultado.

### Como escolher

| O método | Verifique |
|---|---|
| calcula ou decide algo | o resultado |
| muda um objeto ou o banco | o estado |
| fala com outro sistema: e-mail, pagamento, fila | a chamada |
| chama outra classe **sua** | o resultado das duas juntas |

Na última linha estão quase todos os testes ruins. No experimento de `four-pillars-of-a-good-unit-test`, o teste que verificava uma chamada interna falhou em uma refatoração sem nenhum erro e passou com um cálculo errado.

### Passe do terceiro para o primeiro

Um método que calcula **e** envia obriga você a usar um mock para testar o cálculo. Divida-o:

```java
String text = Receipts.textFor(order);
mailer.send(order.email(), text);
```

Agora o texto é testado pelo resultado, com quantos casos você quiser, e só um teste precisa do mock. A lição `functional-architecture-and-testability` continua essa ideia.

## Trade-offs

- **Não transforme tudo em função pura.** Um carrinho que muda é natural em Java. Testar pelo estado é bom.
- **Um `verify` aceita pouco.** Se a ordem dos parâmetros muda, o teste quebra, mesmo com tudo funcionando.
- **O `verifyNoMoreInteractions` quase sempre é demais.** Ele falha quando alguém acrescenta uma chamada inofensiva.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020), Capítulo 6 "Styles of Unit Testing", pp. 119-128
- [JUnit 5 User Guide](https://docs.junit.org/current/user-guide/)
- [java.util.List (Java SE 25 & JDK 25)](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/List.html)
