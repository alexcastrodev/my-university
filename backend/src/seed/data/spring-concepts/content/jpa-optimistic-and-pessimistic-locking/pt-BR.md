---
version: 1.0
updatedAt: 2026-12-23
title: "JPA: lock otimista e pessimista"
summary: "Como impedir que um salvamento apague o de outra pessoa: @Version para edição por pessoas, lock pessimista para disputa frequente, UPDATE atômico para contas simples. Com tentativas e tempos medidos, retry, SKIP LOCKED e a armadilha dos updates em massa."
---
## Objective

Duas pessoas abrem o mesmo pedido, as duas editam e as duas salvam. Sem um lock, o segundo salvamento apaga o primeiro e ninguém fica sabendo. Há duas formas de evitar isso. A **pessimista** supõe que o conflito vai acontecer e faz os outros esperarem: quem lê a linha para alterar segura a linha até o fim da transação. A **otimista** supõe que o conflito é raro, deixa todos trabalharem, e confere no final se a linha mudou nesse meio-tempo.

A ideia otimista foi descrita por Kung e Robinson em 1981, com a transação dividida em uma fase de *leitura*, uma de *validação* e uma de *escrita*. O `@Version` do JPA é uma versão dessa ideia reduzida a uma coluna. O paper também deixa dois avisos que continuam valendo: o método depende de os conflitos serem raros, e uma transação que perde a validação precisa recomeçar, então uma azarada pode nunca terminar.

Este concept mostra os dois em JPA, com medições em Spring Boot 4.2.1, Hibernate 7.4 e PostgreSQL 18.

## Use Cases

- **Formulários de edição**, em que passam minutos entre abrir a tela e salvar. Otimista, porque nenhum lock de banco pode ficar preso durante esse tempo.
- **Saldos, estoque e assentos** que muitas requisições disputam no mesmo instante. Pessimista, ou um `UPDATE` atômico.
- **APIs REST com `ETag` e `If-Match`**, que são a mesma conferência de versão transportada por HTTP.
- **Uma fila de trabalho em tabela**, com vários workers pegando linhas diferentes (`SKIP LOCKED`).

## Deep Dive

### Otimista: @Version

```java
@Entity
class Stock {
    @Id @GeneratedValue Long id;
    @Version int version;
    int balance;
}
```

Nada mais muda no código. No flush, o Hibernate coloca no `WHERE` a versão que leu:

```sql
update stock set balance=?, version=? where id=? and version=?
```

Se alguém salvou antes, a versão não casa mais, zero linhas são atualizadas e o Hibernate lança uma exceção. O Spring a traduz para `ObjectOptimisticLockingFailureException`, uma subclasse de `OptimisticLockingFailureException`.

### A versão precisa viajar com a tela

Um erro frequente é carregar a entidade de novo na hora de salvar e copiar os campos do formulário para ela. A versão recém-lida é sempre a atual, então a conferência nunca falha e a edição da outra pessoa é apagada.

A versão precisa sair junto com os dados e voltar com eles:

```java
record StockForm(long id, int version, int balance) {}

@Transactional
public void update(StockForm form) {
    Stock stock = stocks.findById(form.id()).orElseThrow();
    if (stock.version != form.version()) {
        throw new OptimisticLockingFailureException("changed by someone else");
    }
    stock.balance = form.balance();
}
```

Alterar `stock.version` à mão para forçar a comparação não funciona: o Hibernate ignora o valor colocado em uma entidade gerenciada. Quando uma entidade desanexada com versão antiga é passada para `merge`, a conferência acontece sozinha:

```
OptimisticLockException: Row was already updated or deleted by another transaction
```

Na camada web, responda `409 Conflict` (ou `412 Precondition Failed` ao usar `If-Match`) e mostre ao usuário os dados atuais.

### Pessimista: @Lock

```java
interface Accounts extends JpaRepository<Account, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from Account a where a.id = :id")
    Account lock(Long id);
}
```

No PostgreSQL, o Hibernate gera:

```sql
select ... from account a1_0 where a1_0.id=? for no key update of a1_0
```

Outros bancos recebem `for update`. A variante `no key` do PostgreSQL bloqueia outros escritores do mesmo jeito, e ainda deixa outra transação inserir uma linha com chave estrangeira para esta.

O lock dura até o fim da transação. A segunda transação espera nesse `SELECT` e depois lê o valor já atualizado. Chamado fora de uma transação, o método falha com `TransactionRequiredException: No active transaction`.

### Quanto cada um custa sob disputa

200 saques de 1 na **mesma linha**, em 10 threads, a partir de um saldo de 1000. É o pior caso para o método otimista:

| Estratégia | Tentativas | Conflitos | Saldo final | Tempo |
|---|---|---|---|---|
| sem lock | 200 | 0 informados | **978 (errado)** | 104 ms |
| `UPDATE` atômico | 200 | 0 | 800 | 97 ms |
| pessimista | 200 | 0 | 800 | 689 ms |
| otimista, repetindo até conseguir | 1.911 | 1.711 | 800 | 684 ms |

Leia a coluna de tentativas, e não só o tempo. Pessimista e otimista levaram o mesmo tempo aqui, porque cada operação tem uma pausa de 2 ms e nos dois casos só uma vence por vez. A diferença é que o otimista fez o trabalho quase 10 vezes, usando conexões e CPU para jogar o resultado fora. Com cada operação em uma linha diferente, o otimista não espera nem repete.

### Tentando de novo

O Spring Framework 7 traz `@Retryable`, ativado com `@EnableResilientMethods`:

```java
@Retryable(includes = OptimisticLockingFailureException.class, maxRetries = 20, delay = 2, jitter = 2)
@Transactional
public void take(long id) { ... }
```

O retry precisa ficar **por fora** da transação, para que cada tentativa abra uma nova e leia a linha de novo. Com as duas anotações no mesmo método foi isso que aconteceu no teste, e o saldo ficou certo. Mas 20 das 200 chamadas **desistiram mesmo depois de 20 repetições**. É a starvation que Kung e Robinson descreveram. Retry resolve conflito ocasional. Para conflito constante, mude de estratégia.

Repetir automaticamente é correto para "subtraia 1". Para um formulário editado por uma pessoa é errado, porque aplica a edição sobre dados que ela nunca viu.

### Sem esperar: NOWAIT e SKIP LOCKED

O hint `jakarta.persistence.lock.timeout` controla a espera:

```java
@Lock(LockModeType.PESSIMISTIC_WRITE)
@QueryHints(@QueryHint(name = "jakarta.persistence.lock.timeout", value = "0"))   // NOWAIT
Optional<Stock> findWithLockById(Long id);
```

| Valor | Acrescentado à cláusula de lock | Resultado com a linha presa |
|---|---|---|
| nenhum | nada | espera |
| `0` | `nowait` | `could not obtain lock on row in relation "stock"` |
| `-2` (Hibernate) | `skip locked` | pula para a próxima linha livre |

Com `-2`, dois workers pedindo "a primeira linha pendente" ao mesmo tempo receberam as linhas 1 e 2. É a base de uma fila em tabela.

### Updates em massa passam por fora da versão

Um `update` em JPQL não carrega entidades, e não mexe na versão a não ser que você peça:

| Comando | Versão |
|---|---|
| `update Stock s set s.balance = 0 where s.id = :id` | de 1 para 1 |
| `update versioned Stock s set s.balance = 0 where s.id = :id` | de 1 para 2 |

No primeiro caso, quem estava com a linha aberta salva por cima sem nenhum conflito. `versioned` é uma extensão do Hibernate. Em JPQL padrão, incremente a coluna à mão: `set s.version = s.version + 1`.

## Trade-offs

- **Comece pelo mais simples que resolve.** Conta em uma linha é um `UPDATE` atômico. Edição por pessoas é `@Version`. O pessimista é para quando a regra precisa ler, decidir e gravar, e a disputa é frequente.
- **O pessimista transforma conflito em espera, e pode dar deadlock.** Duas transações que travam as linhas A e B em ordens opostas se bloqueiam, e o banco encerra uma delas (`ERROR: deadlock detected`). Trave sempre na mesma ordem, por exemplo por `id`:
  ```java
  accounts.lock(Math.min(from, to));
  accounts.lock(Math.max(from, to));
  ```
- **O otimista transforma conflito em um erro que alguém precisa tratar.** Um `@Version` sem tratamento da exceção é um 500 para o usuário.
- **A versão protege uma linha.** Uma regra que abrange várias ("pelo menos um médico de plantão") precisa de `SERIALIZABLE`, ou de um lock em uma linha comum (veja `transactional-propagation-isolation-and-proxy-pitfalls`).
- **Um lock preso durante a chamada a outro sistema** faz todos esperarem por esse sistema. Faça a chamada externa antes ou depois, nunca no meio.

## Documentation Links

- [On Optimistic Methods for Concurrency Control (Kung e Robinson, 1981)](https://doi.org/10.1145/319566.319567) - paper
- [Spring Data JPA Reference: Locking](https://docs.spring.io/spring-data/jpa/reference/jpa/locking.html) - doc
- [Hibernate ORM User Guide: Locking](https://docs.hibernate.org/orm/7.4/userguide/html_single/#locking) - doc
- [Spring Framework Reference: Resilience Features](https://docs.spring.io/spring-framework/reference/core/resilience.html) - doc
- [PostgreSQL: Explicit Locking](https://www.postgresql.org/docs/18/explicit-locking.html) - doc
