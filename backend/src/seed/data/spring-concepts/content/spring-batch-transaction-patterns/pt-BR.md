---
version: 1.1
updatedAt: 2026-12-24
title: Padrões de Gerenciamento de Transações no Spring Batch
summary: Como combinar um banco com uma fila sem XA: registrar a mensagem na mesma transação, deixar a chave primária decidir e usar uma outbox para avisar outros sistemas.
---
## Objective

Uma transação protege um banco. Quando o job também usa uma fila, outro banco ou uma API, um pode confirmar e o outro falhar. Esta lição mostra a saída prática: aceitar que uma mensagem pode chegar duas vezes e fazer com que a segunda **não mude nada**.

## Use Cases

- Ler mensagens de uma fila e atualizar uma tabela.
- Gravar no banco e avisar outro sistema.
- Evitar cobrar ou baixar o estoque duas vezes.

## Deep Dive

Testei o código com Spring Framework 7.1 e PostgreSQL 17.

### Por que não dá para confirmar os dois juntos

```mermaid
sequenceDiagram
    participant Q as Fila
    participant J as Job
    participant D as Banco
    Q->>J: mensagem 42
    J->>D: atualiza o estoque
    J->>D: commit
    Note over J: o processo morre aqui
    Q->>J: mensagem 42 de novo
```

O banco confirmou, mas a fila não soube. Ela entrega de novo. Na ordem contrária, a mensagem se perderia. Repetir é o problema menor, porque tem solução.

### Reconheça a mensagem repetida

Registre o identificador na mesma transação da mudança:

```java
@Transactional
public void handle(String messageId) {
  int inserted = jdbc.update(
      "insert into processed_message (id) values (?) on conflict do nothing", messageId);
  if (inserted == 0) {
    return;
  }
  jdbc.update("update stock set qty = qty - 1");
}
```

O `id` precisa ser a chave primária de `processed_message`. Se a transação falha, as duas linhas são desfeitas juntas, e a mensagem pode ser processada de novo.

### Não pergunte antes para gravar depois

Uma versão comum faz um `select` para ver se a mensagem já foi processada. Ela falha quando duas cópias chegam juntas. Entreguei 100 mensagens, 4 vezes cada, com 8 threads:

| Versão | Itens baixados do estoque |
|---|---|
| `select`, e depois `insert` | **384** |
| `insert ... on conflict do nothing` | 100 |

Entre a pergunta e a gravação, a outra thread pergunta a mesma coisa, e as duas recebem "ainda não". Com a chave primária, quem decide é o banco.

### Operações que já podem ser repetidas

Às vezes nenhuma tabela é necessária:

| Repetir dá outro resultado | Repetir dá o mesmo resultado |
|---|---|
| `qty = qty - 1` | `status = 'SHIPPED'` |
| `insert` simples | `insert ... on conflict do update` |

Prefira a segunda coluna quando puder escolher.

### Avisar outro sistema: a outbox

Para enviar uma mensagem quando os dados mudam, grave-a em uma tabela do **mesmo** banco:

```sql
begin;
insert into orders (id, total) values (42, 90.00);
insert into outbox (id, type, payload) values (gen_random_uuid(), 'OrderCreated', '{"id":42}');
commit;
```

Outro processo lê a tabela e envia as mensagens. Se ele morre depois de enviar, envia de novo, e o outro lado reconhece o `id`. Veja a lição `outbox-pattern`, em System Design.

### E as transações XA?

XA confirma dois bancos juntos, com um coordenador entre eles. Existe, e o Spring suporta com o `JtaTransactionManager`. Mas é lento, precisa de um coordenador com disco próprio, e o Kafka e as APIs HTTP não participam. Hoje é raro em projetos novos.

## Trade-offs

- **A tabela de mensagens cresce.** Apague as antigas, depois do tempo máximo em que a fila pode repetir.
- **O identificador precisa vir de quem envia.** Se for gerado no recebimento, cada cópia tem um diferente.
- **O mais simples é usar um banco só.** Se as tabelas do Spring Batch e os seus dados estão no mesmo, a transação já cobre os dois.
- **"Exatamente uma vez" depende de você.** A fila entrega pelo menos uma vez. O seu código torna a segunda vez inofensiva.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 9, "Transaction management", section 9.4, "Transaction management patterns", p. 259-274 — doc
- [Spring Framework Reference — Application server-specific integration (JTA `JtaTransactionManager`)](https://docs.spring.io/spring-framework/reference/data-access/transaction/application-server-integration.html) — doc
- [Spring Boot Reference — Distributed Transactions with JTA](https://docs.spring.io/spring-boot/reference/io/jta.html) — doc
