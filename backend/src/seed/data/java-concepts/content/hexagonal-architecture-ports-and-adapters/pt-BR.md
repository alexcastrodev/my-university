---
version: 1.0
updatedAt: 2026-12-23
title: "Arquitetura hexagonal: portas e adaptadores"
summary: "As regras de negócio sem nenhuma dependência de banco, HTTP ou framework, testadas em 8 ms sem mocks, e um teste que derruba o build quando alguém quebra a fronteira."
---
## Objective

Manter as regras de negócio sem nenhuma dependência do banco, do HTTP ou de um framework, e testá-las em milissegundos. Essa é a **arquitetura hexagonal**, também chamada de **portas e adaptadores**, descrita por Alistair Cockburn.

## Use Cases

- Testar a regra de um pagamento exige subir o Spring, um banco e um servidor falso.
- A mesma operação precisa ser chamada por HTTP, por uma fila e por uma tarefa agendada.
- Trocar o fornecedor de pagamento sem mexer nas regras.

## Deep Dive

### A ideia em um desenho

```mermaid
flowchart LR
    HTTP[Controller HTTP] --> UC
    Q[Consumidor da fila] --> UC
    subgraph Dentro
        UC[PayOrder] --> D[Order]
        UC --> P1([Orders])
        UC --> P2([Payments])
    end
    JDBC[JdbcOrders] -.implementa.-> P1
    API[ProviderPayments] -.implementa.-> P2
```

- **Porta**: uma interface que pertence ao lado de dentro e fala a língua do negócio.
- **Adaptador**: a classe do lado de fora que liga uma porta a uma tecnologia.
- **A única regra**: as dependências apontam para dentro. O lado de dentro nunca importa o de fora.

O número seis não tem significado. O desenho é um hexágono só para caber vários lados.

### O lado de dentro

```java
public record Order(String id, List<Line> lines, Status status) {
    public long total() { ... }
    public Order pay() {
        if (status == Status.PAID) throw new IllegalStateException("already paid");
        return new Order(id, lines, Status.PAID);
    }
}

public interface Orders   { Optional<Order> find(String id); void save(Order order); }
public interface Payments { boolean charge(String orderId, long cents); }

public class PayOrder {
    private final Orders orders;
    private final Payments payments;
    // construtor

    public boolean pay(String id) {
        var order = orders.find(id).orElseThrow();
        var paid = order.pay();                          // regra: não paga duas vezes
        if (!payments.charge(id, order.total())) return false;
        orders.save(paid);
        return true;
    }
}
```

Não há nenhuma anotação. `Payments` diz "cobrar", não "enviar um POST ao fornecedor". A porta nasce do que o lado de dentro **precisa**, não do que a tecnologia oferece.

### Os testes

Os adaptadores do teste são um mapa e um lambda:

```java
@Test
void refusedPaymentLeavesTheOrderOpen() {
    var useCase = new PayOrder(orders, (id, cents) -> false);
    assertFalse(useCase.pay("o1"));
    assertEquals(OPEN, orders.find("o1").orElseThrow().status());
}
```

Três testes dessa regra rodaram em 8 ms no total. Nenhuma biblioteca de mocks foi necessária.

### O lado de fora

```java
@RestController
class PaymentController {
    @PostMapping("/orders/{id}/payment")
    ResponseEntity<Void> pay(@PathVariable String id) {
        return payOrder.pay(id) ? ResponseEntity.noContent().build()
                                : ResponseEntity.status(402).build();
    }
}

@Configuration
class Wiring {
    @Bean PayOrder payOrder(Orders orders, Payments payments) { return new PayOrder(orders, payments); }
}
```

O status HTTP, o JSON e a transação moram aqui. O adaptador do banco é testado à parte, contra um banco real.

### Fazendo a regra derrubar o build

```java
@Test
void theInsideDoesNotKnowTheOutside() {
    noClasses().that().resideInAnyPackage("shop.domain..", "shop.app..")
        .should().dependOnClassesThat()
        .resideInAnyPackage("shop.adapter..", "java.sql..", "javax.sql..", "org.springframework..")
        .check(new ClassFileImporter().importPackages("shop"));
}
```

Colocar um campo `JdbcOrders` dentro de `PayOrder` faz o teste falhar e mostra o lugar:

```
Architecture Violation: Rule 'no classes that reside in any package ['shop.domain..', ...' was violated
Field <shop.app.PayOrder.direct> has type <shop.adapter.JdbcOrders>
```

Sem esse teste, a regra dura até a primeira tarefa urgente.

### Onde está a dificuldade real

**A transação.** No exemplo, se `save` falha depois de `charge`, o cliente pagou e o pedido está aberto. Nenhum desenho resolve isso: é preciso um outbox, ou uma cobrança idempotente com conciliação (veja `outbox-pattern`).

**Dois modelos da mesma coisa.** A entidade JPA é um adaptador. Mantê-la separada de `Order` exige converter. Em um sistema com poucas regras, usar a entidade como domínio é uma decisão aceitável, desde que seja uma decisão.

### Hexagonal, onion, clean

São variações da mesma regra: as dependências apontam para o negócio. Mudam os nomes e o número de anéis. Escolha um vocabulário e siga em frente.

## Trade-offs

- **Para um CRUD é desperdício.** Se o caso de uso só copia campos do JSON para a tabela, três camadas de conversão não acrescentam nada.
- **Interface para tudo não é o objetivo.** Crie uma porta onde há uma tecnologia externa. Uma classe de cálculo não precisa de uma.
- **O banco vaza mesmo assim.** Paginação, travas e consultas com várias tabelas influenciam a porta. Aceite um método específico (`findLatePage`) antes de inventar um genérico.
- **O adaptador em memória pode mentir.** Ele não tem restrição de unicidade nem transação. Rode os mesmos testes também contra o adaptador real.

## Documentation Links

- [Alistair Cockburn: Hexagonal Architecture](https://alistair.cockburn.us/hexagonal-architecture) - doc
- [ArchUnit User Guide](https://www.archunit.org/userguide/html/000_Index.html) - doc
