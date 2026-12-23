---
version: 1.0
updatedAt: 2026-12-23
title: "@Transactional: propagação, isolamento e armadilhas do proxy"
summary: "O que @Transactional decide por você: quais exceções causam rollback, o que acontece quando um método transacional chama outro, e por que uma transação em READ COMMITTED ainda perde atualizações. Com lost update e write skew reproduzidos no PostgreSQL 18."
---
## Objective

`@Transactional` parece um interruptor: coloque em um método e ele vira tudo ou nada. Na verdade é um conjunto de decisões com valores padrão. Quando uma exceção causa rollback? O que acontece quando um método transacional chama outro? O que esta transação enxerga das outras que rodam ao mesmo tempo? Os padrões são razoáveis, e cada um tem um caso em que faz, em silêncio, algo diferente do que o leitor espera.

A última pergunta é a mais antiga. Em 1995, Berenson, Bernstein, Gray, Melton e os O'Neil mostraram que os níveis de isolamento do padrão SQL estavam definidos de forma ambígua, e que deixavam de fora anomalias que bancos reais permitem. Eles deram nome a duas que importam em toda aplicação web: **lost update** (atualização perdida) e **write skew**. Este concept reproduz as duas com Spring Boot 4.2.1, Hibernate 7.4 e PostgreSQL 18, junto com as regras de rollback e propagação. Todo resultado mostrado veio da execução do código.

## Use Cases

- **Decidir onde a transação começa e termina**, em geral no método de serviço que representa uma operação de negócio.
- **Manter um registro de auditoria** mesmo quando a operação auditada falha.
- **Explicar uma `UnexpectedRollbackException`** lançada por um método que capturou todas as exceções.
- **Proteger um contador, um saldo ou um estoque** que várias requisições alteram ao mesmo tempo.
- **Descobrir por que um método `@Transactional` rodou sem transação.**

## Deep Dive

### Primeiro, confirme que existe uma transação

`@Transactional` é aplicado por um proxy (veja `spring-aop-proxies-aspects-and-self-invocation`), então uma chamada por `this` passa por fora dele:

```java
@Transactional
public String inner() {
    return "transaction active: " + TransactionSynchronizationManager.isActualTransactionActive();
}
public String outer() { return this.inner(); }
```

```
inner called from outside => transaction active: true
inner called through this => transaction active: false
```

Nada falha. Cada chamada ao repositório ainda abre a sua própria transação pequena, e a operação deixa de ser atômica. A correção é mover o método para outro bean, ou usar `TransactionTemplate`. Durante o desenvolvimento, `logging.level.org.springframework.transaction.interceptor=TRACE` mostra cada transação sendo aberta e fechada.

### Exceção checked faz commit

| O método lança | Linha salva? |
|---|---|
| `IllegalStateException` (unchecked) | não |
| `IOException` (checked) | **sim** |
| `IOException` com `rollbackFor = Exception.class` | não |

Por padrão, o Spring faz rollback em `RuntimeException` e `Error`, e faz commit em exceção checked. A regra vem do EJB, em que uma exceção checked era um resultado de negócio. A referência do Spring hoje aconselha trocar o padrão da aplicação inteira, a não ser que você dependa dessa convenção:

```java
@EnableTransactionManagement(rollbackOn = RollbackOn.ALL_EXCEPTIONS)
```

Uma exceção que você captura dentro do método e não relança não é vista pelo proxy, então a transação faz commit.

### Propagação: participar ou ser independente

Com o padrão, `REQUIRED`, um método transacional interno **participa** da transação que já existe. São dois escopos lógicos e uma transação física, e o interno pode condená-la:

```java
@Transactional
public void placeOrder(Order order) {
    orders.save(order);
    try {
        loyalty.addPoints(order);      // @Transactional, lança IllegalStateException
    } catch (IllegalStateException e) {
        log.warn("no points this time", e);
    }
}
```

O autor quer que o pedido sobreviva. O resultado:

```
UnexpectedRollbackException: Transaction silently rolled back because it has been marked as rollback-only
row saved: false
```

Quando a exceção atravessou o proxy de `loyalty`, a transação compartilhada foi marcada como rollback-only. Capturar depois não remove a marca, e o commit falha.

Com `REQUIRES_NEW`, o método interno suspende a transação externa e abre outra, com commit próprio:

| Cenário | Resultado |
|---|---|
| interno `REQUIRES_NEW` falha, externo captura | linha do externo salva |
| auditoria interna `REQUIRES_NEW` faz commit, externo falha | auditoria salva, linha de negócio desfeita |

O preço é uma **segunda conexão** enquanto a primeira continua aberta. Com um pool de 2 conexões e 2 requisições simultâneas, cada uma segurou uma e ficou esperando outra:

```
CannotCreateTransactionException: HikariPool-1 - Connection is not available,
request timed out after 3005ms (total=2, active=2, idle=0, waiting=0)
```

As duas falharam. A referência do Spring pede um pool maior que o número de threads simultâneas em pelo menos 1. Quando o trabalho interno só precisa acontecer depois do commit, um `@TransactionalEventListener` evita o problema (veja `spring-application-events`).

Os outros valores são mais raros: `MANDATORY` falha se não há transação, `NOT_SUPPORTED` a suspende, `NESTED` usa um savepoint, `SUPPORTS` aceita os dois casos, e `NEVER` falha se houver uma.

### Isolamento: o lost update

O paper de 1995 chama de P4: uma transação lê um valor, outra o atualiza, e a primeira grava de volta um resultado calculado a partir do valor antigo. Em código parece inofensivo:

```java
@Transactional
public void withdraw(long id) {
    Account account = accounts.findById(id).get();
    account.balance = account.balance - 1;
}
```

200 saques de 1, em 10 threads, a partir de um saldo de 1000:

| Estratégia | Sucesso | Falha | Saldo final | Esperado |
|---|---|---|---|---|
| `READ COMMITTED` (padrão do PostgreSQL) | 200 | 0 | **978** | 800 |
| `REPEATABLE_READ` | 21 | 179 | 979 | 979 |
| `READ COMMITTED` com `UPDATE` atômico | 200 | 0 | 800 | 800 |

Na primeira linha, 178 saques desapareceram sem nenhum erro. **Ter uma transação não ajudou**, porque a transação garante tudo ou nada, e não que ninguém alterou a linha entre a sua leitura e a sua escrita.

Na segunda, o PostgreSQL recusa a escrita sobre uma linha que mudou:

```
CannotAcquireLockException: ERROR: could not serialize access due to concurrent update
```

O dado fica certo, e a aplicação precisa repetir as operações que falharam.

A terceira costuma ser a melhor resposta para um contador, porque o banco faz a leitura e a escrita em um comando só:

```java
@Modifying
@Query("update Account a set a.balance = a.balance - 1 where a.id = :id and a.balance >= 1")
int take(Long id);   // 0 significa saldo insuficiente
```

Quando a regra não cabe em um `UPDATE`, use um lock (veja `jpa-optimistic-and-pessimistic-locking`).

### Isolamento: o write skew

Dois médicos estão de plantão e pelo menos um precisa ficar. Cada transação conta os médicos, vê 2 e retira **a sua própria** linha. Elas escrevem em linhas diferentes, então não há conflito em nenhuma linha para detectar:

| Nível | Alice | Bob | De plantão no final |
|---|---|---|---|
| `REPEATABLE_READ` | saiu | saiu | **0** |
| `SERIALIZABLE` | saiu | erro | 1 |

```
ERROR: could not serialize access due to read/write dependencies among transactions
```

No PostgreSQL, `REPEATABLE READ` é snapshot isolation, e o paper de 1995 mostrou que snapshot isolation permite write skew. `SERIALIZABLE` o detecta pelas dependências entre leituras e escritas, a técnica descrita por Ports e Grittner em 2012. Os nomes dos níveis não significam a mesma coisa em todos os bancos, então teste naquele que você usa.

```java
@Transactional(isolation = Isolation.SERIALIZABLE)
public void leaveShift(String doctor) { ... }
```

`isolation` só tem efeito quando o método **abre** a transação. Se ele participa de uma existente, o valor é ignorado por padrão.

### readOnly

Com `@Transactional(readOnly = true)`, uma entidade foi carregada e teve o saldo alterado de 100 para 1. O saldo no banco continuou 100, sem nenhum erro: o Hibernate não faz flush nesse modo. É útil para consultas, porque pula o dirty checking. Não é um controle de acesso.

## Trade-offs

- **Transações curtas.** A conexão e os locks ficam presos até o fim do método. Uma chamada HTTP no meio amarra o pool à velocidade de outro sistema:
  ```java
  @Transactional
  void pay(Order o) { orders.save(o); gateway.charge(o); }   // conexão presa durante o charge
  ```
- **`REQUIRES_NEW` isola a falha e gasta outra conexão.** Use para um registro que precisa sobreviver, e não como forma de calar uma `UnexpectedRollbackException`.
- **Um nível mais forte troca dado errado por erro.** `REPEATABLE_READ` e `SERIALIZABLE` só ficam completos com um retry, e ele precisa rodar a transação inteira de novo. Com 200 operações na mesma linha, 179 falharam na primeira tentativa.
- **Aumente o nível por operação.** A maioria dos métodos vive bem com o padrão. Os que leem, decidem e gravam são os que precisam de atenção.
- **Testes podem esconder tudo.** Um teste `@Transactional` abre ele mesmo a transação, e o método testado participa dela. Uma anotação esquecida, uma auto-invocação e uma regra de rollback errada passam despercebidas.

## Documentation Links

- [A Critique of ANSI SQL Isolation Levels (Berenson et al., 1995)](https://doi.org/10.1145/568271.223785) - paper
- [Serializable Snapshot Isolation in PostgreSQL (Ports e Grittner, 2012)](https://doi.org/10.14778/2367502.2367523) - paper
- [Spring Framework Reference: Transaction Propagation](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html) - doc
- [Spring Framework Reference: Using @Transactional](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html) - doc
- [Spring Framework Reference: Rolling Back a Declarative Transaction](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/rolling-back.html) - doc
- [PostgreSQL: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html) - doc
