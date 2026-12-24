---
version: 1.1
updatedAt: 2026-12-24
title: Configuração de Job no Spring Batch: Restart, Incrementer e Validator
summary: Como preventRestart(), incrementer() e validator() controlam quando um job pode rodar, com o resultado de cada caso, incluindo os parâmetros que um incrementer ignora.
---
## Objective

Conhecer o modelo Job/Step (coberto em `spring-batch-job-model`) é só metade
da história — um job também precisa dizer se pode ser reiniciado, como novos
parâmetros de execução são gerados para runs repetidas, e se uma execução deve
ser rejeitada de cara por parâmetros ausentes. O livro expressa essas três
coisas como atributos e elementos filhos do vocabulário XML `<job>`/`<step>`;
hoje as mesmas três preocupações são expressas como chamadas de método no
`JobBuilder`.

## Use Cases

- Marcar um job de execução única (ex.: um job destrutivo de migração de
  dados) como não reiniciável, para que uma segunda tentativa de execução
  falhe ruidosamente em vez de rodar de novo, em silêncio, um trabalho
  destrutivo.
- Gerar automaticamente um parâmetro novo e sempre único (como uma data de
  execução) a cada nova execução de um job recorrente, sem que quem chama
  precise calculá-lo por conta própria.
- Rejeitar a execução de um job imediatamente — antes de qualquer step rodar
  — quando um parâmetro obrigatório (como `date`) está ausente, em vez de
  falhar lá no fundo da lógica de um step.

## Deep Dive

Testei cada caso com o Spring Batch 6.1.

### `preventRestart()`: um job que não pode continuar

```java
@Bean
Job importProducts(JobRepository jobRepository, Step readWrite) {
  return new JobBuilder("importProducts", jobRepository)
      .preventRestart()
      .start(readWrite)
      .build();
}
```

Depois de uma falha, iniciar de novo com os mesmos parâmetros lança `JobRestartException`. **Ele não impede o job de rodar com outros parâmetros:** no meu teste, rodou normalmente. Para rodar um job uma única vez, use sempre os mesmos parâmetros.

### `incrementer(...)`: um parâmetro novo para cada execução

```java
@Bean
Job importProducts(JobRepository jobRepository, Step readWrite) {
  return new JobBuilder("importProducts", jobRepository)
      .incrementer(new RunIdIncrementer())
      .start(readWrite)
      .build();
}
```

O `jobOperator.startNextInstance(job)` calcula o próximo parâmetro: `run.id=1`, depois `run.id=2`.

**Cuidado: com um incrementer, os seus parâmetros são ignorados.** Chamei `start(job, d=9)` neste job, e ele rodou só com `run.id=3`. O `d` sumiu. Escolha um dos dois:

- **Você passa os parâmetros** (a data, o arquivo): não use um incrementer.
- **Você só quer rodar de novo:** use um incrementer e o `startNextInstance`.

### `validator(...)`: recusar parâmetros errados

```java
DefaultJobParametersValidator validator = new DefaultJobParametersValidator(
    new String[] {"date"},        // obrigatório
    new String[] {"productId"});  // opcional
```

Entregue ao job com `.validator(validator)`. Antes do primeiro step:

| Parâmetros | Resultado |
|---|---|
| sem `date` | `InvalidJobParametersException` |
| `date` e um desconhecido | roda, com um aviso no log |
| só `date` | roda |

A segunda linha merece cuidado. Um nome com erro de digitação em um parâmetro **opcional** não para o job. Para uma regra rígida, escreva o seu próprio `JobParametersValidator`.

### Vindo do XML do livro

O livro de 2012 configura isto em XML, um formato depreciado desde a versão 6.0:

| XML | Java |
|---|---|
| `restartable="false"` | `.preventRestart()` |
| `incrementer="..."` | `.incrementer(...)` |
| `<validator>` | `.validator(...)` |
| `next="..."` | `.next(...)` |
| `parent` e `abstract` | um método Java que você reutiliza |

## Trade-offs

- **O `preventRestart()` passa o trabalho para você.** Depois de uma falha, alguém precisa corrigir os dados à mão. Prefira steps que podem ser repetidos sem dano.
- **O `RunIdIncrementer` torna toda execução nova.** Com ele, um job nunca diz "já foi feito" e pode importar o mesmo arquivo duas vezes.
- **Valide no job só o que dá para conferir rápido.** O validator roda antes dos steps. Não é o lugar para ler o arquivo inteiro.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 3, "Batch configuration", section 3.1, "The Spring Batch XML vocabulary", and section 3.2, "Configuring jobs and steps", p. 53-61 — doc
- [Spring Batch Reference — Configuring a Job (JobBuilder, preventRestart, incrementer, validator)](https://docs.spring.io/spring-batch/reference/job/configuring-job.html) — doc
- [Spring Batch API — JobParametersValidator / DefaultJobParametersValidator](https://docs.spring.io/spring-batch/docs/current/api/org/springframework/batch/core/job/DefaultJobParametersValidator.html) — doc
- [Spring Batch 6.0 Migration Guide — XML namespace deprecation](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
