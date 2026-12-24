---
version: 1.1
updatedAt: 2026-12-24
title: "Spring Batch Reprocessando em Erro: RetryPolicy, RetryTemplate e Retry via AOP"
summary: Três formas de tentar de novo com o Spring Framework 7: RetryTemplate, @Retryable e o retry de um step, quantas chamadas cada configuração faz e onde cada uma cabe.
---
## Objective

Alguns erros somem sozinhos: uma rede que falhou por um segundo, um servidor que estava reiniciando. Tentar de novo resolve. Desde a versão 7, o Spring Framework tem isso pronto, sem a biblioteca Spring Retry. Esta lição mostra as três formas de usar e onde cada uma cabe.

## Use Cases

- Chamar a API de um parceiro que às vezes não responde.
- Tentar de novo um método de um serviço, sem escrever um loop.
- Saber quantas vezes as tentativas aconteceram.

## Deep Dive

Testei tudo com Spring Batch 6.1 e Spring Framework 7.1.

### A política

```java
RetryPolicy policy = RetryPolicy.builder()
    .maxRetries(3)
    .delay(Duration.ofMillis(100))
    .multiplier(2)
    .jitter(Duration.ofMillis(20))
    .includes(ResourceAccessException.class)
    .build();
```

- **`maxRetries(3)`** significa 3 **novas** tentativas: 4 chamadas no total. No Spring Retry, `maxAttempts(3)` eram 3 no total.
- **`multiplier(2)`** dobra a espera: 100, 200 e 400 ms.
- **`jitter`** varia um pouco a espera. Sem ele, 50 processos que falharam juntos tentam de novo juntos.
- **`includes`** diz quais erros merecem uma nova tentativa. Sem ele, todos merecem, até um formato errado.

A classe fica em `org.springframework.core.retry`.

### 1. Qualquer trecho de código: `RetryTemplate`

```java
RetryTemplate retry = new RetryTemplate(policy);

List<Discount> discounts = retry.execute(() -> partner.findDiscounts());
```

Testei com uma chamada que sempre falha: 4 chamadas em 750 ms e, no fim, uma `RetryException`. O erro original está no `getCause()`.

### 2. Um método: `@Retryable`

```java
@Service
class DiscountService {

  @Retryable(maxRetries = 3, delay = 100, multiplier = 2, jitter = 20,
      includes = ResourceAccessException.class)
  List<Discount> findDiscounts() {
    return restClient.get().uri("/discounts").retrieve()
        .body(new ParameterizedTypeReference<>() {});
  }
}
```

Coloque `@EnableResilientMethods` em uma classe de configuração. Sem isso, a anotação não faz nada.

- **Uma chamada dentro da mesma classe não tenta de novo.** Testei `this.findDiscounts()`: uma única chamada, e o erro subiu. O Spring só enxerga chamadas que vêm de outro objeto.
- **Com `@Transactional` no mesmo método, cada tentativa tem a sua transação.** Testei no PostgreSQL com uma chave repetida nas duas primeiras tentativas: a terceira gravou normalmente.

### 3. Itens de um step

Em um step, use `.faultTolerant().retryPolicy(policy)`. Aqui há uma diferença importante: **a nova tentativa acontece na mesma transação do chunk.** No PostgreSQL, um erro do banco não se resolve assim. Veja `spring-batch-fault-tolerant-step-configuration`.

Desde a versão 6, a leitura também é tentada de novo. Os livros dizem que não. Testei um reader que falhou uma vez, e o step terminou como `COMPLETED`.

### Saiba que aconteceu

```java
.retryListener(new RetryListener() {
  @Override
  public void beforeRetry(RetryPolicy policy, Retryable<?> operation) {
    log.warn("trying again: {}", operation.getName());
  }
})
```

Sem esse registro, um serviço que falha 3 vezes em toda chamada parece saudável, só lento.

### Qual escolher

| Situação | Use |
|---|---|
| chamada a um serviço externo | `@Retryable` no método que chama |
| um bloco dentro de um tasklet | `RetryTemplate` |
| erro do banco em um chunk | writer com `NESTED`, ou reinicie o job |

## Trade-offs

- **Só repita o que pode ser repetido.** Se o servidor cobrou o cartão e a resposta se perdeu, a nova tentativa cobra de novo. Mande um identificador que o outro lado reconheça.
- **Em um step, a espera segura a transação.** Com 1 segundo de espera, que é o padrão, as travas do banco ficam mais 1 segundo.
- **As tentativas se multiplicam.** Se o cliente HTTP tenta 3 vezes e o seu método tenta 4, o servidor recebe 12 chamadas. Escolha um lugar só.
- **Se o serviço ficou fora por horas, tentar de novo não ajuda.** Deixe o job falhar e reinicie depois.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 8, "Implementing bulletproof jobs", section 8.3, "Retrying on error", p. 234-242 — doc
- [Spring Batch Reference — Retry (6.0: now uses Spring Framework core retry)](https://docs.spring.io/spring-batch/reference/retry.html) — doc
- [Spring Framework Reference — Resilience Features (@Retryable, RetryTemplate, RetryPolicy)](https://docs.spring.io/spring-framework/reference/core/resilience.html) — doc
- [Spring Framework API — org.springframework.core.retry.RetryPolicy](https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/core/retry/RetryPolicy.html) — doc
- [Spring Retry project (org.springframework.retry)](https://github.com/spring-projects/spring-retry) — doc
- [Spring Batch 6.0 Migration Guide (deprecated FaultTolerantStepBuilder / batch: namespace)](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
