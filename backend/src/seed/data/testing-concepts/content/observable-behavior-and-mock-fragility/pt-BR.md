---
version: 1.1
updatedAt: 2026-12-24
title: "Comportamento Observável vs. Detalhes de Implementação: Por que Mocks Deixam os Testes Frágeis"
summary: Uma pergunta para fazer antes de cada verify, para testar o que é visível de fora e parar de quebrar testes em cada refatoração.
---
## Objective

Mocks não são ruins. O que deixa um teste frágil é verificar uma chamada que **ninguém de fora vê**. Esta lição mostra como separar o comportamento visível dos detalhes internos e dá uma pergunta para usar antes de cada `verify`.

## Use Cases

- Decidir se um `verify` deve existir.
- Corrigir um teste que quebra em cada refatoração.
- Revisar testes com muitos mocks.

## Deep Dive

### A pergunta

> Se eu tirar esta chamada e chegar ao mesmo resultado de outra forma, alguém de fora vai perceber?

- **Sim:** é comportamento visível. Verifique.
- **Não:** é um detalhe interno. Verifique o resultado.

### Um exemplo

```java
class Purchases {
  private final Stock stock;
  private final Mailer mailer;

  Purchases(Stock stock, Mailer mailer) {
    this.stock = stock;
    this.mailer = mailer;
  }

  boolean buy(String email, String product, int quantity) {
    if (!stock.remove(product, quantity)) {
      return false;
    }
    mailer.sendReceipt(email, product, quantity);
    return true;
  }
}
```

| Chamada | Quem percebe | Teste |
|---|---|---|
| `mailer.sendReceipt(...)` | o cliente, na caixa de e-mail | `verify` |
| `stock.remove(...)` | ninguém: o que importa é o estoque no fim | compare o estoque |

```java
@Test
void sellsAndSendsTheReceipt() {
  var stock = new Stock(Map.of("pen", 10));
  var mailer = mock(Mailer.class);

  boolean sold = new Purchases(stock, mailer).buy("ana@example.com", "pen", 4);

  assertTrue(sold);
  assertEquals(6, stock.quantityOf("pen"));
  verify(mailer).sendReceipt("ana@example.com", "pen", 4);
}
```

O `Stock` é real. Se amanhã a retirada se chamar `reserve`, ou for feita em dois passos, o teste continua passando.

### Não verifique uma pergunta

Este é o erro mais comum:

```java
when(users.count()).thenReturn(10);

var report = new Reports(users).create();

assertEquals(10, report.users());
verify(users).count();   // remova
```

A linha anterior já prova que a contagem foi usada. O `verify` só acrescenta um motivo para quebrar: um cache ou outra consulta daria o mesmo relatório.

A regra vem de separar os métodos em dois tipos:

| Tipo | Exemplo | No teste |
|---|---|---|
| **pergunta**: devolve algo | `find`, `count` | `when`, nunca `verify` |
| **ordem**: faz algo do lado de fora | `send`, `charge`, `publish` | `verify` |

### Quanto isso custa, medido

No experimento de `four-pillars-of-a-good-unit-test`, um teste só com `verify` em uma classe interna:

- **falhou** em uma refatoração sem nenhum erro;
- **passou** com um erro no desconto e com um erro nos impostos.

É a pior combinação possível.

### Se há detalhes internos demais à vista

Quando o teste precisa saber a ordem das chamadas, a classe pode estar mostrando demais. Por exemplo, obrigar quem a usa a chamar `normalize` antes de `rename`. Faça as duas coisas dentro de um método só. O código e o teste ficam mais simples.

## Trade-offs

- **"Fora" depende de onde você olha.** Para uma biblioteca, cada método público é visível. Para uma aplicação, só a API, as mensagens e a tela.
- **Às vezes uma chamada interna é o requisito.** "Consulte o serviço pago só uma vez" justifica um `verify(service, times(1))`, porque o custo é visível.
- **Um log é um detalhe, exceto quando alguém depende dele,** como um registro de auditoria exigido por lei.

## Lab

Neste lab você recebe o `TransferService` **pronto e funcionando**. Seu trabalho é testá-lo aplicando a regra de fronteira do artigo: só se faz mock de comunicações que cruzam a fronteira da aplicação e continuam observáveis por algo de fora. O `Ledger` (em processo) nunca vira mock neste lab; o `AuditGateway` (a fronteira real do sistema) é a única coisa que vira. A ideia central é sentir que verificar chamadas internas deixa o teste frágil, enquanto assertar o resultado observável o deixa sobreviver a refatorações.

**O cenário**

Uma transferência debita uma conta e, só se der certo, avisa um sistema de auditoria.

- `Ledger`: colaborador em processo que guarda saldos em memória (`openAccount`, `hasSufficientFunds`, `debit`, `balanceOf`). Nenhum cliente de fora fala com ele, é detalhe de implementação.
- `AuditGateway`: interface (`logTransfer(accountId, amountCents)`) que representa um sistema de auditoria fora do processo. Alguém de fora está de fato observando essa chamada, então ela é comportamento observável.
- `TransferService.transfer(accountId, amountCents)`: devolve `false` sem tocar em nada se não há saldo; senão debita o `Ledger`, chama `logTransfer` e devolve `true`.
- `TransferServiceTest`: tem apenas `mockAuditGateway` como `@Mock` (com `MockitoExtension`), e um método de fábrica `createLedgerWithBalance(...)` a implementar.

**O que você vai fazer, passo a passo**

1. **Construir um ledger de verdade (TODO-00).** Em `createLedgerWithBalance`, crie um `Ledger` novo, chame `openAccount(accountId, startingBalanceCents)` e devolva. É um objeto real, nunca um mock, e todos os testes passam por aqui.
2. **Transferência com sucesso (TODO-01).** Com `createLedgerWithBalance("acct-1", 1000)`, monte `new TransferService(ledger, mockAuditGateway)`, chame `transfer("acct-1", 400)` e confira que devolve `true` e que `ledger.balanceOf("acct-1")` é 600, o estado do ledger real. Só então faça `verify` de `logTransfer("acct-1", 400)` no gateway: aqui o `verify` é legítimo porque o gateway é a fronteira.
3. **Saldo insuficiente (TODO-02).** Com só 100 centavos, `transfer("acct-1", 400)` devolve `false` e o saldo continua 100. Use `Mockito.verifyNoInteractions(mockAuditGateway)` para provar que a fronteira nunca foi tocada.
4. **Transferir o saldo exato (TODO-03).** Evite a alternativa tentadora e frágil de mockar o `Ledger` e fazer `verify(mockLedger).debit(...)`, porque nenhum cliente pediu "chame `debit()`". Com um ledger real de 500, faça `transfer("acct-1", 500)`, confira `true` e que `balanceOf("acct-1")` é 0. O teste olha o resultado, não a chamada interna que o produziu.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar por que renomear `Ledger.debit()` não quebraria seus testes, e por que o `verify` do `AuditGateway` é aceitável enquanto um `verify` do `Ledger` não seria.

**Desafios opcionais**

- **TODO-04:** com 1000 centavos, faça `transfer("acct-1", 100)` duas vezes e use `Mockito.verify(mockAuditGateway, Mockito.times(2))` para confirmar duas chamadas a `logTransfer("acct-1", 100)`. Contar chamadas é legítimo porque quem está sendo verificado é a fronteira.

**Pré-requisitos:** o lab `test-doubles-stubs-and-mocking` (`@Mock`, `when()`, `verify()` do Mockito), o artigo de observable behavior and mock fragility (mock vs stub, intra-sistema vs inter-sistemas) e ler `TransferService`, `Ledger` e `AuditGateway` em `src/main/java`.

**Como rodar:** clone o repositório, entre em `testing-concepts/observable-behavior-and-mock-fragility` e rode `mvn test` (ou, da raiz, `mvn -pl testing-concepts/observable-behavior-and-mock-fragility test`). A fábrica lança `UnsupportedOperationException` e os testes começam com `fail("TODO-NN: not implemented yet")`, então os testes vermelhos são o seu checklist.

## Documentation Links

- Vladimir Khorikov, *Unit Testing Principles, Practices, and Patterns* (Manning, 2020), Capítulo 5 "Mocks and Test Fragility", seções 5.1-5.4, pp. 92-118 (book)
- [Mockito API: classe `Mockito`](https://javadoc.io/doc/org.mockito/mockito-core/latest/org/mockito/Mockito.html) (doc)
- [JUnit 5 User Guide](https://docs.junit.org/current/user-guide/) (doc)
