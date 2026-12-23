---
version: 1.0
updatedAt: 2026-12-23
title: "Ciclos de vida como máquina de estados"
summary: "A regra estava certa, e mesmo assim 1.990 de 2.000 pedidos ficaram despachados e cancelados ao mesmo tempo. A lista de transições em um lugar só, e o UPDATE que garante um único vencedor."
---
## Objective

Um pedido nasce, é pago, é despachado, é entregue. Ou é cancelado. No código, isso costuma virar uma coluna `status` e dezenas de `if` espalhados, cada um com a sua ideia do que é permitido.

Um dia aparece um pedido despachado **e** cancelado. O cliente recebeu o produto e o dinheiro de volta.

Uma **máquina de estados** é um nome pomposo para algo simples: uma lista dos estados possíveis, e de qual pode ir para qual. Este conceito põe essa lista em um lugar só, e mostra por que a conferência em Java não basta quando duas pessoas clicam ao mesmo tempo.

## Use Cases

- **Pedidos, pagamentos, entregas.**
- **Documentos com aprovação**: rascunho, em revisão, publicado.
- **Contas e assinaturas**: teste, ativa, atrasada, encerrada.
- **Jobs em segundo plano**: esperando, rodando, pronto, falhou.

## Deep Dive

### Desenhe antes de escrever

```mermaid
stateDiagram-v2
    [*] --> NEW
    NEW --> PAID
    NEW --> CANCELLED
    PAID --> SHIPPED
    PAID --> CANCELLED
    SHIPPED --> DELIVERED
    DELIVERED --> [*]
    CANCELLED --> [*]
```

Cinco estados poderiam ter 25 transições. Este desenho permite **5**. As outras 20 são bugs possíveis, e o desenho levanta perguntas que ninguém tinha feito: um pedido despachado pode ser cancelado? E se a entrega falhar? Faça com quem conhece o negócio.

### A lista em um lugar só

```java
enum Status {
    NEW, PAID, SHIPPED, DELIVERED, CANCELLED;

    private static final Map<Status, Set<Status>> NEXT = Map.of(
            NEW, EnumSet.of(PAID, CANCELLED),
            PAID, EnumSet.of(SHIPPED, CANCELLED),
            SHIPPED, EnumSet.of(DELIVERED),
            DELIVERED, EnumSet.noneOf(Status.class),
            CANCELLED, EnumSet.noneOf(Status.class));

    boolean canBecome(Status next) { return NEXT.get(this).contains(next); }
}
```

Quem muda o status pergunta ao `canBecome`, e ninguém escreve o próprio `if`. Um teste passa pelas 25 combinações e imprime as permitidas, para comparar com o desenho.

### Dois cliques ao mesmo tempo

O estoque despacha, e o cliente cancela, no mesmo segundo. O código natural lê o pedido, confere, e grava. Rodei as duas operações juntas em 2.000 pedidos pagos:

| Como grava | Despachado **e** cancelado |
|---|---|
| ler, conferir `canBecome`, gravar | **1.990 de 2.000** |
| `UPDATE` com o estado esperado | 0 de 2.000 |

Na primeira forma, os dois leem `PAID`, os dois podem, e os dois gravam. A regra estava certa, e foi aplicada a um valor velho. (Fiz os dois começarem juntos de propósito. Em produção é raro, e por isso ninguém acha no teste.)

Na segunda, a conferência vai junto com a gravação:

```sql
UPDATE orders SET status = 'SHIPPED' WHERE id = ? AND status = 'PAID';
```

Se mudou 1 linha, é sua. Se mudou **0**, alguém chegou antes: leia de novo e decida. O banco garante que só um dos dois ganha. Com JPA, o `@Version` tem o mesmo efeito: veja `jpa-optimistic-and-pessimistic-locking`.

E faça as ações **depois** de ganhar. Mandar o e-mail "seu pedido foi despachado" antes do `UPDATE` avisa sobre algo que pode não ter acontecido.

### O banco como última tranca

```sql
CREATE TABLE orders (
    id       int PRIMARY KEY,
    status   text NOT NULL CHECK (status IN ('NEW','PAID','SHIPPED','DELIVERED','CANCELLED')),
    tracking text,
    CONSTRAINT shipped_has_tracking
        CHECK (status NOT IN ('SHIPPED','DELIVERED') OR tracking IS NOT NULL)
);
```

Um erro de digitação (`SHIPED`) e um pedido despachado sem código de rastreio foram recusados, venham de onde vierem: da aplicação, de um script, de alguém com acesso ao banco de madrugada.

Um `CHECK` comum vê só a linha nova, então não sabe de qual estado ela veio. Quem garante a transição é o `UPDATE` condicional.

### Quando cada estado tem os seus dados

Uma única classe `Order` tem `payment` e `tracking` que às vezes são `null`, e cada método começa conferindo. Com um tipo para cada estado, a pergunta some:

```java
sealed interface Order {
    record New(int id) implements Order {
        Paid pay(String payment) { return new Paid(id, payment); }
    }
    record Paid(int id, String payment) implements Order {
        Shipped ship(String tracking) { return new Shipped(id, payment, tracking); }
    }
    record Shipped(int id, String payment, String tracking) implements Order {}
}

new Order.New(1).pay("p1").ship("BR1");   // ok
new Order.New(1).ship("BR1");             // error: cannot find symbol
```

Despachar sem ter pago **não compila**. E quem recebe um `Paid` sabe que o pagamento existe.

Vale a pena onde as regras são muitas e o código conhece o estado. Para um pedido que veio do banco, você ainda precisa de um `switch` para descobrir qual é. Comece pelo `enum`, e passe para isto se as conferências de `null` incomodarem. É a mesma ideia de `parse-dont-validate`.

### Guarde a história

A coluna diz onde o pedido está. Não diz como chegou lá. Uma tabela `order_event(order_id, from, to, at, by)`, gravada na mesma transação, responde "quem cancelou isto, e quando?", que é a primeira pergunta do atendimento.

## Trade-offs

- **Você não precisa de uma biblioteca.** Um `enum` e um `UPDATE` cobrem a maioria dos casos. Para processos de dias, com prazos e pessoas no meio, olhe ferramentas de workflow.
- **Dois assuntos independentes são duas colunas.** Pagamento e entrega têm vidas separadas. Juntar dá `PAID_SHIPPED`, `PAID_NOT_SHIPPED`, e o número de estados explode.
- **Evite booleanos.** `paid`, `shipped` e `cancelled` como três colunas permitem 8 combinações, e a maioria não faz sentido.
- **Um estado novo é uma migração.** O código antigo não o conhece. Primeiro publique a versão que o entende, e só depois comece a gravá-lo.
- **Deixe uma saída para as pessoas.** A realidade quebra regras, e o atendimento vai precisar corrigir um pedido. Faça uma operação para isso, com motivo e registro, ou vão fazer direto no banco.

## Documentation Links

- [PostgreSQL 18: Constraints](https://www.postgresql.org/docs/18/ddl-constraints.html) - doc
- [PostgreSQL 18: Transaction Isolation](https://www.postgresql.org/docs/18/transaction-iso.html) - doc
- [JEP 409: Sealed Classes](https://openjdk.org/jeps/409) - doc
