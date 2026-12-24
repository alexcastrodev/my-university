---
version: 1.1
updatedAt: 2026-12-24
title: Herança de Configuração XML no Spring Batch: abstract e parent
summary: Como compartilhar configuração entre steps do Spring Batch com um método Java, como abstract e parent faziam isso em XML e como converter um no outro sem perder nem ganhar um listener.
---
## Objective

Vários steps costumam repetir a mesma configuração. Em Java, coloque o que é comum em um método. Em projetos antigos com XML, `abstract` e `parent` fazem isso. Esta lição mostra os dois, para você escrever código novo e converter o antigo.

## Use Cases

- Usar o mesmo limite e o mesmo listener em todos os steps.
- Ler um job em XML de um projeto antigo.
- Converter esse job para Java sem perder um listener.

## Deep Dive

Testei o código Java com Spring Batch 6.1.

### Em Java: um método com o que é comum

```java
private StepBuilder commonStep(String name, JobRepository jobRepository) {
  return new StepBuilder(name, jobRepository)
      .startLimit(5)
      .listener(durationListener);
}

@Bean
Step importProducts(JobRepository jobRepository, PlatformTransactionManager transactionManager,
    ItemReader<Product> reader, ItemWriter<Product> writer) {
  return commonStep("importProducts", jobRepository)
      .<Product, Product>chunk(100)
      .transactionManager(transactionManager)
      .reader(reader)
      .writer(writer)
      .build();
}
```

Cada step chama o método e acrescenta o resto. Se a parte comum mudar, você muda um só lugar.

Os listeners são **somados**: no meu teste, o do método e o do step foram chamados.

### Em XML: `abstract` e `parent`

Este formato está depreciado desde a versão 6.0:

```xml
<step id="parentStep" abstract="true">
  <tasklet start-limit="5">
    <chunk commit-interval="100"/>
  </tasklet>
</step>

<step id="importProducts" parent="parentStep">
  <tasklet>
    <chunk reader="reader" writer="writer" commit-interval="15"/>
  </tasklet>
</step>
```

- **`abstract="true"`** é só um modelo e não roda.
- **`parent`** copia a configuração do modelo. O que o filho escreve vence: aqui, o chunk tem 15 itens.

### Convertendo de XML para Java

| XML | Java |
|---|---|
| `abstract="true"` | um método privado que devolve o `StepBuilder` |
| `parent="parentStep"` | uma chamada a esse método |
| `<listeners merge="true">` | o comportamento normal do `.listener(...)` |
| `<listeners>` sem `merge` | não use o método comum: no XML, a lista do filho **substitui** a do pai |

A última linha é a mais fácil de perder. Procure por `merge` antes de converter: sem ele, um listener do pai não rodava no XML e agora passaria a rodar.

### Duas opções que vale compartilhar

| Opção | Efeito em um reinício |
|---|---|
| `.startLimit(5)` | permite iniciar o step no máximo 5 vezes para a mesma instância |
| `.allowStartIfComplete(true)` | roda o step de novo, mesmo que já tenha terminado |

Com `startLimit(2)`, a terceira tentativa terminou com `StartLimitExceededException`. Com `allowStartIfComplete(true)`, o primeiro step rodou de novo em todo reinício. Use só em steps que podem ser repetidos, como uma validação.

## Trade-offs

- **Compartilhe pouco.** Um método com dez parâmetros é mais difícil de ler do que dois steps completos.
- **Deixe o tamanho do chunk em cada step.** O valor ideal depende dos dados daquele step.
- **Não converta tudo de uma vez.** Converta um job por vez e compare a quantidade de itens lidos e gravados antes e depois.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 3, "Batch configuration", section 3.4.4, "Configuration inheritance", p. 83-86 — doc
- [Spring Batch Reference — Inheriting from a Parent Step](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/inheriting-from-parent.html) — doc
- [Spring Batch Reference — Configuring a Step (StepBuilder)](https://docs.spring.io/spring-batch/reference/step/chunk-oriented-processing/configuring.html) — doc
- [Spring Batch 6.0 Migration Guide — XML namespace deprecation](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
