---
version: 1.1
updatedAt: 2026-12-24
title: "Boas Práticas de Mocking: Só em Testes de Integração, Spies e Tipos que Você Possui"
summary: Como verificar a quantidade e o conteúdo de uma chamada, onde colocar o substituto para achar um campo errado no JSON e por que não fazer mock de um SDK.
---
## Objective

Você já decidiu que uma chamada precisa ser verificada com um mock, como o envio de um e-mail. Esta lição mostra como fazer isso bem: de uma forma que percebe uma cobrança em dobro e um campo errado no JSON. Testei cada caso.

## Use Cases

- Garantir que um cartão não é cobrado duas vezes.
- Verificar o conteúdo de uma mensagem publicada em uma fila.
- Testar a integração com o SDK de outra empresa.

## Deep Dive

Rodei tudo com Mockito 5.25.

### Verifique a quantidade

Testei um código que, por engano, envia o mesmo e-mail duas vezes:

| Verificação | Resultado |
|---|---|
| `verify(mailer).send("ana", "hi")` | **falha**: ela percebe a repetição |
| `verify(mailer, atLeastOnce()).send("ana", "hi")` | passa |

O `verify` sem mais nada significa "exatamente uma vez". Prefira-o. O `atLeastOnce` esconde uma cobrança em dobro.

E teste o caso contrário: quando a compra é recusada, `verify(mailer, never()).send(any(), any())`.

### Verifique o conteúdo

O `anyString()` em um `verify` aceita até um texto vazio. Passe o valor exato. Para um objeto com vários campos, capture-o:

```java
var message = ArgumentCaptor.forClass(OrderPlaced.class);
verify(publisher).publish(message.capture());

assertEquals("A1", message.getValue().orderId());
assertEquals(1700, message.getValue().total());
```

Se for um record, comparar diretamente é ainda mais simples: `verify(publisher).publish(new OrderPlaced("A1", 1700))`.

### Coloque o substituto o mais longe possível

Esta é a escolha que mais muda o que o teste encontra. A minha classe enviava este JSON, com um erro no nome do campo:

```json
{"adress": "ana", "text": "hi"}
```

| Onde estava o substituto | Resultado |
|---|---|
| na minha interface `Mailer` | **passa** |
| em um servidor HTTP falso | falha |

Com o mock na interface, a classe que monta o JSON nunca rodou. Use os dois níveis:

- **Um ou poucos testes do cliente,** com um servidor HTTP falso (`testing-http-clients-with-wiremock`): endereço, JSON, erros, timeout.
- **Os outros testes,** com um mock da sua interface, que é rápido e simples.

### Não faça mock do que não é seu

Uma classe de um SDK de pagamento pode ter dezenas de métodos e regras que você não conhece. Com um mock, você testa o que **imagina** sobre ela.

Crie uma interface pequena só com o que você precisa:

```java
interface Payments {
  Receipt charge(String customer, int cents);
}
```

Uma classe a implementa com o SDK. Quando o SDK muda, só essa classe muda, e os testes do resto não.

### Onde não deve haver mocks

Em uma classe com regras de negócio. Se ela precisa de um mock, ela decide e age ao mesmo tempo. Separe as duas coisas (veja `functional-architecture-and-testability`).

## Trade-offs

- **Quantos mocks por teste?** Não há limite. Se uma compra cobra, envia e publica, são três. O que importa é que todos estejam na borda da aplicação.
- **Um substituto escrito por você pode ser mais legível** quando muitos testes repetem o mesmo `verify`. Por exemplo, `mailer.assertReceiptSentTo("ana")`.
- **Use o `InOrder` só quando a ordem é um requisito,** como cobrar antes de entregar.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020), Capítulo 9 "Mocking Best Practices", Seções 9.1-9.2, pp. 217-228 (book)
- [Mockito API: classe `Mockito`](https://javadoc.io/doc/org.mockito/mockito-core/latest/org/mockito/Mockito.html) (doc)
- [Mockito API: modo de verificação `Times`](https://javadoc.io/doc/org.mockito/mockito-core/latest/org/mockito/verification/Times.html) (doc)
