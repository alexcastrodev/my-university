---
version: 1.1
updatedAt: 2026-12-24
title: "Pré-requisitos de Teste de Banco de Dados e Gerenciamento de Transações"
summary: Três erros de produção que somem quando o teste tem @Transactional, quando usar a anotação e uma armadilha com classes base.
---
## Objective

Colocar `@Transactional` em um teste é prático: os dados somem no fim. Mas o teste passa a rodar dentro de uma transação que **não existe em produção**, e três erros comuns desaparecem. Esta lição mostra cada um, medido, e diz quando usar a anotação.

## Use Cases

- Descobrir por que uma função dá certo no teste e não em produção.
- Provar que um erro desfaz todas as mudanças.
- Preparar o banco dos testes com as mesmas tabelas da produção.

## Deep Dive

Rodei tudo com Spring Boot 4.2.1 e PostgreSQL 17.

### Primeiro: as mesmas tabelas da produção

Crie as tabelas do teste com as **mesmas migrations** (Flyway ou Liquibase) que rodam em produção. Com `ddl-auto=create`, o Hibernate inventa as tabelas, e um erro na migration só aparece no deploy.

Use `spring.jpa.hibernate.ddl-auto=validate`: a aplicação se recusa a iniciar se uma entidade não combina com a tabela.

### Três erros que o `@Transactional` esconde

Este serviço esqueceu a anotação:

```java
@Service
class Profiles {
  private final Customers customers;

  Profiles(Customers customers) {
    this.customers = customers;
  }

  // falta o @Transactional aqui
  void rename(Long id, String name) {
    customers.findById(id).orElseThrow().setName(name);
  }
}
```

Sem uma transação, ninguém salva a mudança. Rodei os mesmos testes de duas formas:

| Situação | Teste com `@Transactional` | Teste sem ele, como em produção |
|---|---|---|
| `rename` sem uma transação no serviço | nome mudou: **passa** | o nome não mudou |
| ler uma lista `lazy` fora do serviço | **passa** | `LazyInitializationException` |
| e-mail enviado em um `@TransactionalEventListener` | **0 e-mails** | 1 e-mail |

Nos dois primeiros, o teste empresta a transação dele ao código. No terceiro, é o contrário: a transação do teste nunca é confirmada, então o evento "depois do commit" nunca acontece.

### Quando usar cada um

| O que você testa | `@Transactional` no teste |
|---|---|
| uma consulta ou um mapeamento | sim, é prático |
| um serviço que salva, publica ou pode falhar no meio | **não** |
| uma aplicação em uma porta real | **não**: não funciona |

Sobre a última linha: com `RANDOM_PORT`, o servidor usa outra thread e outra transação. Salvei um cliente em um teste, e ele continuava lá no seguinte.

### Prove que um erro desfaz tudo

```java
@Test
void aRefusedTransferChangesNothing() {
  assertThrows(IllegalStateException.class,
      () -> transfers.transfer(checkingId, closedId, 5_000));

  assertEquals(10_000, accounts.findById(checkingId).orElseThrow().getBalanceCents());
}
```

A classe não tem `@Transactional`. Assim, a leitura vai ao banco, depois do fim da transação do serviço. O custo é limpar os dados você mesmo (veja `database-testing-lifecycle-and-scope`).

### Uma armadilha com uma classe base

Coloquei os testes em uma classe base e o `@Transactional` só na subclasse. Os testes herdados rodaram **sem** transação, e os dados ficaram no banco. A anotação vale para os métodos da classe onde ela está e das subclasses dela, mas não para os métodos escritos na classe acima. O mesmo acontece com os seus serviços.

Para ter certeza, o `TestTransaction.isActive()` responde dentro do teste.

## Trade-offs

- **Sem `@Transactional`, um teste depende de uma boa limpeza.** Vale a pena: ele roda como em produção.
- **Você não precisa mudar todos os testes.** Comece pelos de serviços que salvam em mais de uma tabela.
- **O `open-in-view` esconde o segundo erro na web.** O Spring Boot o deixa ligado, e o erro só aparece em tarefas e filas.

## Lab

Neste lab você recebe o `TransferService` **pronto e funcionando** e duas classes de teste com métodos que falham de propósito. Seu trabalho é provar que a fronteira transacional realmente funciona, e entender por que a forma de escrever o *teste* decide se essa prova é real ou só coincidência. A ideia central: uma classe de teste NÃO `@Transactional` deixa o `transfer()` rodar na sua própria transação de verdade, e uma classe `@Transactional` ganha rollback automático de cada teste, sem limpeza manual.

**O cenário**

Transferir dinheiro entre contas como uma única operação atômica.

- `Account`: entidade com `owner` (único), `balanceCents` e `closed`. `debit` e `credit` mexem no saldo.
- `AccountRepository`: repositório JPA com `findByOwner`, que devolve `Optional`.
- `TransferService.transfer(from, to, amountCents)`: um método `@Transactional` que debita a origem e depois lança `IllegalStateException` se a conta de destino estiver fechada. A exceção deve desfazer o débito.
- `TransferServiceTest` (`@SpringBootTest`, sem `@Transactional`) e `TransactionRollbackTest` (`@SpringBootTest` com `@Transactional` na classe) são os testes a completar.

Leia o comentário da classe `TransferServiceTest`. Se ela fosse transacional, o `transfer()` (propagação `REQUIRED`) entraria na transação do teste em vez de abrir a sua, e reler o saldo dentro do mesmo teste poderia ver o débito ainda não revertido. O teste passaria ou falharia pelo motivo errado. O custo de manter a classe não transacional é a limpeza manual: o `tearDown()` já chama `deleteAll()`.

**O que você vai fazer, passo a passo**

1. **Provar o rollback (TODO-00).** Em `TransferServiceTest`, chame `transferService.transfer(checkingId, closedId, 5_000)` e confira que lança `IllegalStateException`. Depois recarregue a conta corrente com `accountRepository.findById(checkingId)` e confira que o saldo continua 10_000: o débito feito antes na mesma chamada foi desfeito junto.
2. **Provar o commit (TODO-01).** Salve uma conta de destino aberta (por exemplo `new Account("Savings", 0, false)`), transfira 3_000 e confira que não lança. Recarregue as duas contas: a corrente deve ter 7_000 e a de destino 3_000.
3. **Linha visível no próprio teste (TODO-02).** Em `TransactionRollbackTest`, salve uma `Account` com owner "Temp Rollback Check" e confira que `findByOwner("Temp Rollback Check")` está presente.
4. **Linha que não vaza (TODO-03).** Em outro teste, confira que `findByOwner("Temp Rollback Check")` está VAZIO. Ninguém apagou nada: a transação do teste anterior foi revertida sozinha, e isso vale seja qual for a ordem em que o JUnit rode os dois.

**Como saber que terminou**

`mvn test` fica todo verde. Você consegue explicar por que `TransferServiceTest` precisa do `tearDown()` e `TransactionRollbackTest` não, e o que mudaria no teste do rollback se você colocasse `@Transactional` na primeira classe.

**Desafios opcionais**

- **TODO-04:** em `TransactionRollbackTest`, salve uma `Account` com owner "Temp Commit Check", use `TestTransaction.flagForCommit()` e `TestTransaction.end()` para forçar um commit real no meio do teste e confira que a linha sobreviveu. Depois apague você mesmo, porque o rollback automático não vale mais para ela.

**Pré-requisitos:** o lab `testing-jpa-hibernate` (ou base equivalente de Spring Data JPA e `@Transactional`) e ler `Account`, `AccountRepository` e `TransferService` em `src/main/java`.

**Como rodar:** clone o repositório, entre em `testing-concepts/database-testing-prerequisites-and-transactions` e rode `mvn test` (ou, da raiz, `mvn -pl testing-concepts/database-testing-prerequisites-and-transactions test`). Os métodos de teste começam com `fail("TODO-NN: not implemented yet")`, então os testes vermelhos são o seu checklist.

## Documentation Links

- Vladimir Khorikov, "Unit Testing Principles, Practices, and Patterns" (Manning, 2020), Capítulo 10 "Testing the database", Seções 10.1-10.2, pp. 230-243 (book)
- [Flyway: migrações de banco de dados](https://documentation.red-gate.com/fd) (doc)
- [Spring Framework: Gerenciamento de Transações](https://docs.spring.io/spring-framework/reference/data-access/transaction.html) (doc)
