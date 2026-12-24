---
version: 1.1
updatedAt: 2026-12-24
title: Job Repository no Spring Batch: Escolhendo e Configurando a Camada de Persistência
summary: Como configurar o JobRepository do Spring Batch, por que um reinício em dois servidores ao mesmo tempo pode rodar o job duas vezes mesmo com SERIALIZABLE e como uma trava no banco impede isso.
---
## Objective

O `JobRepository` guarda o histórico dos jobs no banco. Esta lição mostra como configurá-lo e o que acontece quando dois servidores iniciam o mesmo job no mesmo instante. A proteção dele tem uma falha, e a lição mostra como fechá-la.

## Use Cases

- Rodar um job em uma aplicação que tem mais de um servidor.
- Manter as tabelas do Spring Batch junto com outras, sem conflito de nomes.
- Descobrir por que a mensagem de erro no histórico está cortada.

## Deep Dive

Testei tudo com Spring Batch 6.1, Spring Boot 4.2 e PostgreSQL 17.

### Configuração no Spring Boot

Com o `spring-boot-starter-batch-jdbc`, o repositório já vem pronto. Você o ajusta com propriedades:

```yaml
spring:
  batch:
    jdbc:
      initialize-schema: never
      table-prefix: BATCH_
      isolation-level-for-create: serializable
```

- **`initialize-schema`:** com `never`, você cria as tabelas nas suas migrations.
- **`table-prefix`:** muda o início do nome das tabelas. **O Spring Boot não cria as tabelas com o nome novo.** Com `APP_`, a minha aplicação falhou com `relation "app_job_instance" does not exist`. Copie o script e troque os nomes nele.
- **`isolation-level-for-create`:** veja a próxima seção.

Sem o Spring Boot, ou com um banco só para o histórico, use as anotações:

```java
@Configuration
@EnableBatchProcessing
@EnableJdbcJobRepository(
    dataSourceRef = "batchDataSource",
    transactionManagerRef = "batchTransactionManager")
class BatchConfig {}
```

### Dois servidores iniciam o mesmo job

Um agendamento em uma aplicação com vários servidores inicia o mesmo job em todos eles. Testei 4 inícios no mesmo instante, com os mesmos parâmetros:

| Situação | Quantas vezes o job rodou |
|---|---|
| primeira vez (20 rodadas) | 1, em todas as rodadas |
| reinício depois de uma falha (30 rodadas) | **mais de 1, em todas as rodadas** |

**A primeira vez está protegida.** A tabela não aceita duas instâncias iguais, e os outros recebem um erro. Com o PostgreSQL e o isolamento padrão (`SERIALIZABLE`), foi `CannotAcquireLockException`. Com `READ_COMMITTED`, foi `DuplicateKeyException`.

**O reinício não está.** A instância já existe, e cada servidor cria uma execução nova antes de ver as dos outros. Os três níveis de isolamento que testei deram o mesmo resultado, incluindo o `SERIALIZABLE`.

### Fechando a falha com uma trava

Deixe só um servidor iniciar o job. No PostgreSQL, uma trava do próprio banco basta:

```java
void startOnce(Job job, JobParameters parameters) throws Exception {
  try (Connection c = dataSource.getConnection()) {
    c.setAutoCommit(false);
    try (PreparedStatement st = c.prepareStatement(
        "select pg_try_advisory_xact_lock(hashtext(?))")) {
      st.setString(1, job.getName());
      ResultSet rs = st.executeQuery();
      rs.next();
      if (rs.getBoolean(1)) {              // false: outro servidor está rodando
        jobOperator.start(job, parameters);
      }
    } finally {
      c.rollback();                        // libera a trava
    }
  }
}
```

Com este código, em 30 rodadas o job nunca rodou duas vezes. Se o servidor cair, a conexão fecha e a trava é liberada. O código segura uma conexão durante o job inteiro, então conte com ela no tamanho do pool.

Em outros bancos, uma biblioteca como o ShedLock faz o mesmo com uma tabela.

### Limites das tabelas

A mensagem de erro tem no máximo **2.500** caracteres. Um erro de 5.000 caracteres foi cortado no histórico. Para ver a mensagem completa, olhe o log.

## Trade-offs

- **Não diminua o nível de isolamento sem um motivo.** O padrão é seguro e só é usado por um instante, quando a execução é criada.
- **Um banco separado para o histórico isola a carga,** mas o histórico e os dados deixam de ser gravados na mesma transação.
- **`JobExplorer` e `JobRepositoryFactoryBean` estão depreciados.** O `JobRepository` já faz as consultas, e o `JdbcJobRepositoryFactoryBean` substitui o segundo.
- **O livro de 2012 usa o `MapJobRepositoryFactoryBean`** para o repositório em memória. Ele não existe mais. O atual é o `ResourcelessJobRepository`, que não permite reiniciar do step que falhou.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 3, "Batch configuration", section 3.3, "Configuring the job repository", p. 72-75 — doc
- [Spring Batch Reference — Configuring a JobRepository (@EnableJdbcJobRepository, JdbcJobRepositoryFactoryBean)](https://docs.spring.io/spring-batch/reference/job/configuring-repository.html) — doc
- [Spring Batch Reference — What's New in Spring Batch 6 (JobRepository now extends JobExplorer)](https://docs.spring.io/spring-batch/reference/whatsnew.html) — doc
- [Spring Batch API — Deprecated List (lobHandler / setLobHandler removal)](https://docs.spring.io/spring-batch/docs/current/api/deprecated-list.html) — doc
