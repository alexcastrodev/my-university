---
version: 1.1
updatedAt: 2026-12-24
title: Lançando Jobs do Spring Batch a Partir da Linha de Comando
summary: Como rodar um job do Spring Batch com java -jar, como passar parâmetros com tipo e por que um job que falhou pode sair com código 0 quando o main não chama System.exit.
---
## Objective

Uma forma simples de rodar um job é um comando: `java -jar`. O processo inicia, roda o job e termina. Esta lição mostra como passar os parâmetros e como avisar o sistema que o job falhou. Um detalhe pequeno no método `main` decide se uma falha é vista ou não.

## Use Cases

- Rodar um job com o `cron`, o Kubernetes ou uma ferramenta de CI.
- Rodar de novo, à mão, a importação de um certo dia.
- Rodar um segundo job só quando o primeiro der certo.

## Deep Dive

Testei tudo com Spring Boot 4.2 e Spring Batch 6.1.

### O `main` que mostra a falha

```java
public static void main(String[] args) {
  System.exit(SpringApplication.exit(SpringApplication.run(ImportApplication.class, args)));
}
```

O `main` comum tem só `SpringApplication.run(...)`. Testei os dois com um job que falha:

| `main` | Código de saída de um job que falhou |
|---|---|
| `SpringApplication.run(...)` | **0: o sistema acha que deu certo** |
| com `System.exit(SpringApplication.exit(...))` | 5 |

Sem essa linha, o `cron` e o Kubernetes nunca descobrem o erro.

### Passando parâmetros

```bash
java -jar import.jar \
  date=2026-12-24,java.time.LocalDate,true \
  requestedBy=maria,java.lang.String,false
```

O formato é `nome=valor,tipo,identifica`. A última parte diz se o parâmetro identifica a execução.

- **`date=2026-12-24`** também funciona, mas o valor é um texto. Para o Spring Batch, é **outra** execução: rodei a mesma data das duas formas, e o job rodou duas vezes.
- **`--date=2026-12-24` não funciona.** Com dois traços, é uma propriedade do Spring Boot. O job rodou sem nenhum parâmetro e sem aviso.

### Os códigos de saída

| Código | Significado |
|---|---|
| 0 | o job terminou |
| 5 | o job rodou e falhou |
| 1 | o job não iniciou: já tinha terminado, ou o nome está errado |

Qualquer valor diferente de 0 é um erro. Isso basta para ligar dois jobs:

```bash
java -jar import.jar date=2026-12-24,java.time.LocalDate,true
if [ $? -eq 0 ]; then
  java -jar report.jar date=2026-12-24,java.time.LocalDate,true
fi
```

### Mais de um job na mesma aplicação

Com dois jobs, o Spring Boot não inicia: `Job name must be specified in case of multiple jobs`. Escolha um:

```bash
java -jar import.jar --spring.batch.job.name=importProducts date=2026-12-24,java.time.LocalDate,true
```

### Sem o Spring Boot

O `CommandLineJobOperator` faz o mesmo, com o mesmo formato de parâmetros. Ele também tem os comandos `stop`, `restart` e `recover`. Ele substitui o `CommandLineJobRunner`, depreciado desde a versão 6.0.

## Trade-offs

- **Cada execução inicia a aplicação do zero.** Isso é bom para o isolamento e ruim para um job que roda a cada minuto.
- **Um job com itens pulados sai com 0.** Se isso importa, faça o step falhar acima de um limite ou consulte o histórico.
- **Não coloque uma senha nos parâmetros.** Eles são gravados no banco e aparecem na lista de processos.
- **Ligue poucos jobs pelo código de saída.** Para uma sequência longa com condições, use steps no mesmo job.

## Documentation Links

- Cogoluègnes, Templier, Gregory, Bazoud, "Spring Batch in Action" (Manning, 2012) — Chapter 4, "Running batch jobs", section 4.2, "Launching from the command line", p. 92-97 — doc
- [Spring Batch Reference — Running a Job from the Command Line](https://docs.spring.io/spring-batch/reference/job/running.html) — doc
- [Spring Batch API — CommandLineJobOperator](https://docs.spring.io/spring-batch/reference/api/org/springframework/batch/core/launch/support/CommandLineJobOperator.html) — doc
- [Spring Batch API — Deprecated List (CommandLineJobRunner)](https://docs.spring.io/spring-batch/reference/api/deprecated-list.html) — doc
- [Spring Batch 6.0 Migration Guide](https://github.com/spring-projects/spring-batch/wiki/Spring-Batch-6.0-Migration-Guide) — doc
