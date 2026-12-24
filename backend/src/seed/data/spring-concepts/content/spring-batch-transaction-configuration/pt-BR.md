---
version: 1.1
updatedAt: 2026-12-24
title: Gerenciamento e Configuração de Transações no Spring Batch
summary: O que está dentro da transação de um chunk do Spring Batch, por que o step precisa de um transactionManager explícito, o que o timeout faz de verdade e o efeito do REQUIRES_NEW.
---
## Objective

Cada chunk é uma transação: ou todos os itens são gravados, ou nenhum. Esta lição mostra o que está dentro dessa transação, a configuração que muita gente esquece e que deixa o banco sem proteção, e como o `REQUIRES_NEW` em um serviço grava dados de um chunk que falhou.

## Use Cases

- Entender quais dados ficam depois de um erro.
- Impedir que um chunk travado segure o banco por horas.
- Chamar serviços com `@Transactional` dentro de um job.

## Deep Dive

Testei tudo com Spring Batch 6.1, Spring Boot 4.2 e PostgreSQL 17.

### O que está dentro da transação

```mermaid
flowchart LR
    subgraph T["uma transação"]
        R["lê 100"] --> P["processa 100"] --> W["grava 100"] --> M["salva a posição"]
    end
    T --> C["commit"]
    C --> T
```

Verifiquei cada fase: a leitura, o processamento, a gravação e os métodos do `ChunkListener` rodam dentro da mesma transação. A posição do step também é salva nela. Por isso, os dados e a posição nunca discordam.

### O `transactionManager` é opcional, e você precisa dele

```java
.<Product, Product>chunk(100)
.transactionManager(transactionManager)
```

Sem a segunda linha, o código compila e roda, mas **um erro não desfaz o chunk.** No meu teste, ficaram 156 linhas no banco, em vez de 100. O mesmo vale para `.tasklet(...)`: use `.tasklet(work, transactionManager)`.

Com o Spring Boot, receba o `PlatformTransactionManager` como parâmetro. Ele já é o certo para JDBC ou JPA.

### Um limite de tempo

```java
var attribute = new DefaultTransactionAttribute();
attribute.setTimeout(30);

new StepBuilder("import", jobRepository)
    .<Product, Product>chunk(100)
    .transactionManager(transactionManager)
    .transactionAttribute(attribute)
    .reader(reader)
    .writer(writer)
    .build();
```

O limite conta em segundos e vale para cada chunk. **Ele não interrompe o código.** Testei um limite de 1 segundo com um writer que leva 1,5: o writer foi até o fim, e o commit foi recusado com `TransactionTimedOutException`. Para uma chamada travada, configure o limite do cliente HTTP ou do banco.

Com o mesmo objeto você pode mudar o isolamento, com `setIsolationLevel`. A maioria dos jobs não precisa.

### `@Transactional` nos serviços que o writer chama

Gravei 5 itens por meio de um serviço, e depois o chunk falhou:

| No serviço | Linhas que ficaram |
|---|---|
| `@Transactional` | 0 |
| `@Transactional(propagation = REQUIRES_NEW)` | **5** |

A anotação comum entra na transação do chunk e é desfeita com ele. O `REQUIRES_NEW` abre outra, confirmada na hora. Depois do reinício, esses 5 são gravados de novo.

Use `REQUIRES_NEW` só para o que precisa sobreviver ao erro, como um registro da falha.

### Fora da transação

Se um step não usa banco, como um que descompacta um arquivo, `.tasklet(work)` sem um transaction manager está certo. Isso evita segurar uma conexão à toa.

## Trade-offs

- **O tamanho do chunk é o tamanho da perda.** Com 10.000 itens, um erro no último desfaz 9.999. Também segura as travas por mais tempo.
- **Uma chamada HTTP dentro do chunk segura a conexão.** Com muitos jobs, o pool acaba. Chame antes, em outro step, ou em chunks pequenos.
- **O `REQUIRES_NEW` usa uma segunda conexão.** Com um pool de tamanho 1, o job espera por ele mesmo, até o tempo limite.
- **Dois bancos são duas transações.** Um pode confirmar e o outro falhar. Veja `spring-batch-transaction-patterns`.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 9, "Transaction management", sections 9.1-9.3, "A transaction primer" … "Transaction configuration", p. 252-259 — doc
- [Spring Batch Reference — Transaction Attributes (`.transactionManager()` / `.transactionAttribute()`)](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/transaction-attributes.html) — doc
- [Spring Batch 6.0 API — ResourcelessTransactionManager (org.springframework.batch.infrastructure.support.transaction)](https://docs.spring.io/spring-batch/docs/6.0.x/api/org/springframework/batch/infrastructure/support/transaction/ResourcelessTransactionManager.html) — doc
- [Spring Batch 6.0 Migration Guide (jakarta.transaction, package relocations, XML namespace deprecation)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
- [Spring Framework Reference — Transaction Strategies (PlatformTransactionManager)](https://docs.spring.io/spring-framework/reference/data-access/transaction/strategies.html) — doc
