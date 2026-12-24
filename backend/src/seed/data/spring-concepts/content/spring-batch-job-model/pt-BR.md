---
version: 1.2
updatedAt: 2026-12-24
title: Job Repository, Launcher e Modelo de Job no Spring Batch
summary: O que fazem o JobOperator e o JobRepository, por que o starter de batch do Spring Boot 4 guarda o histórico só em memória e como guardá-lo no banco para poder reiniciar um job.
---
## Objective

Um job do Spring Batch tem duas peças de apoio: o `JobOperator`, que inicia o job, e o `JobRepository`, que registra o que aconteceu. Esta lição mostra o que cada um faz. Mostra também um detalhe do Spring Boot 4 que faz um job perder o histórico sem nenhum aviso.

## Use Cases

- Reiniciar um job do ponto em que parou, sem repetir o que já está pronto.
- Saber quando um job rodou, quantos itens leu e por que falhou.
- Impedir que o mesmo arquivo seja importado duas vezes.

## Deep Dive

Testei tudo com Spring Boot 4.2 e Spring Batch 6.1.

### As peças

| Peça | O que faz |
|---|---|
| `Job` | o processo completo: uma sequência de steps |
| `Step` | uma fase do job |
| `JobOperator` | inicia, para e reinicia jobs |
| `JobRepository` | registra cada execução |

```mermaid
flowchart TD
    E["agendamento, script ou requisição HTTP"] --> O["JobOperator"]
    O --> R["JobRepository<br/>(registra a execução)"]
    O --> J["Job"]
    J --> S1["Step 1"]
    S1 --> S2["Step 2"]
```

O Spring Boot cria as duas peças de apoio. Você injeta e usa:

```java
JobExecution execution = jobOperator.start(importProducts,
    new JobParametersBuilder()
        .addString("file", "products-2026-12-24.csv")
        .toJobParameters());
```

Exemplos mais antigos usam `JobLauncher.run(...)`. Ele está depreciado desde a versão 6.0. O `JobOperator.start(...)` recebe os mesmos argumentos.

### No Spring Boot 4, escolha o starter certo

| Starter | Onde fica o histórico |
|---|---|
| `spring-boot-starter-batch` | **em memória, mesmo quando a aplicação tem um banco** |
| `spring-boot-starter-batch-jdbc` | no banco |

Para reiniciar um job, você precisa do segundo:

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-batch-jdbc</artifactId>
</dependency>
```

Testei um job com dois steps, em que o segundo falhou. Depois, iniciei de novo com os mesmos parâmetros:

| Repositório | Quais steps rodaram na segunda vez |
|---|---|
| banco | só o segundo |
| memória | **os dois** |

Se o primeiro step cobra clientes, a diferença é grave. Em memória, o repositório também só lembra da última execução. Depois de uma outra, o job que já tinha terminado rodou de novo sem erro.

### Não use `@EnableBatchProcessing` com o Spring Boot

Muitos exemplos têm essa anotação. No Spring Boot, ela desliga a configuração automática. No meu teste, com o starter correto e um banco, acrescentar só essa anotação trocou o repositório pelo de memória, **sem erro nem aviso.**

Se você precisar dela, acrescente também o `@EnableJdbcJobRepository`.

### Crie as tabelas

O repositório usa tabelas como `BATCH_JOB_INSTANCE`. O Spring Boot só as cria em um banco embutido, como o H2 em memória. Nos outros, o primeiro job falha, porque a tabela não existe.

- **Em desenvolvimento:** `spring.batch.jdbc.initialize-schema=always`.
- **Em produção:** coloque o script nas suas migrations do Flyway ou do Liquibase. Ele vem dentro do `spring-batch-core`, em `org/springframework/batch/core/`, com um arquivo para cada banco.

### Divida o job em steps

Prefira "descompactar, importar, limpar" a um único step que faz tudo. Depois de um erro, o reinício pula os steps que já terminaram. Cada step também pode ser testado sozinho.

O caminho pode mudar conforme o resultado de um step. Veja `spring-batch-job-instance-execution-flow`.

## Trade-offs

- **O histórico em memória só serve para jobs que podem rodar de novo desde o início.** Ele é mais simples, porque não precisa de tabelas. Um exemplo é um job que só gera um relatório.
- **Use o mesmo banco para o histórico e para os seus dados.** Assim, os dois são gravados na mesma transação. Com dois bancos, um erro entre os dois commits deixa o histórico diferente dos dados.
- **As tabelas crescem.** O Spring Batch não apaga execuções antigas. Planeje uma limpeza.

## Documentation Links

- [Spring Batch in Action (Manning, 2012) — Chapter 1, "Introducing Spring Batch", p. 26-31, and Chapter 2, "Spring Batch concepts", p. 32-43](https://www.manning.com/books/spring-batch-in-action) — doc
- [Spring Batch Reference — Configuring a JobRepository](https://docs.spring.io/spring-batch/reference/job/configuring-repository.html) — doc
- [Spring Batch Reference: Configuring a JobOperator](https://docs.spring.io/spring-batch/reference/job/configuring-operator.html)
- [Spring Boot Reference — Spring Batch](https://docs.spring.io/spring-boot/reference/io/spring-batch.html) — doc
- [Spring Batch 5.0 Migration Guide](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-5.0-Migration-Guide) — doc
- [Spring Batch 6.0 Migration Guide — JobLauncher deprecated in favor of JobOperator](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
