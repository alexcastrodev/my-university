---
version: 1.0
updatedAt: 2026-12-23
title: "Observabilidade com Micrometer e OpenTelemetry"
summary: "Métricas, traces e logs ligados pelo mesmo identificador no Spring Boot 4, e três lugares em que o trace se quebra em silêncio: o RestClient criado à mão, outra thread e o @Observed sem aspecto. Com o que uma média esconde e a tag que criou 10 mil séries."
---
## Objective

Quando uma requisição leva 3 segundos e passa por cinco serviços, "qual deles estava lento?" precisa de uma resposta que não dependa de sorte. Observabilidade é conseguir fazer perguntas novas sobre um sistema em execução, com os dados que ele já emite: **métricas** (quanto, quantos), **traces** (o caminho de uma requisição) e **logs** (o que aconteceu em um ponto).

O modelo usado hoje vem do Dapper, que o Google descreveu em 2010. Cada requisição recebe um identificador, passado de serviço em serviço, e cada etapa vira um **span** com início, fim e pai. Dois dos seus requisitos ainda guiam as ferramentas: custo baixo, e não depender de cada pessoa que programa lembrar de fazer algo.

Este concept monta isso no Spring Boot 4.2.1 com Micrometer e OpenTelemetry, e mostra três lugares em que o trace se quebra em silêncio.

## Use Cases

- **Encontrar a etapa lenta** de uma requisição que atravessa serviços.
- **Ir de um erro no log** a tudo que aconteceu na mesma requisição.
- **Alertar sobre o que o usuário sente**: a latência do 1% mais lento, a taxa de erros.
- **Comparar antes e depois** de um deploy.

## Deep Dive

### O que adicionar

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-opentelemetry</artifactId>
</dependency>
<dependency>
    <groupId>io.micrometer</groupId>
    <artifactId>micrometer-registry-prometheus</artifactId>
</dependency>
```

```properties
spring.application.name=shop
management.endpoints.web.exposure.include=health,prometheus
management.opentelemetry.tracing.export.otlp.endpoint=http://collector:4318/v1/traces
management.tracing.sampling.probability=0.1
```

O **Micrometer** é a API usada pelo código e pelo Spring. O **OpenTelemetry** é o formato e o protocolo (OTLP) em que os dados saem. A ferramenta que guarda e desenha pode ser trocada sem mexer na aplicação.

### Uma requisição, dois serviços

`shop` chama `stock`. Sem uma linha de código de rastreio, o coletor recebeu:

```
shop   http get /orders/{id}      trace 67e9f930...  span 2a1167d8  pai (nenhum)
shop   http get                   trace 67e9f930...  span 86c12bd1  pai 2a1167d8
stock  http get /stock/{id}       trace 67e9f930...  span ...       pai 86c12bd1
```

O identificador viaja em um cabeçalho HTTP, `traceparent`. E aparece nos logs dos dois:

```
[shop]  [67e9f93053f35a82304bbf56ce2a4aff-2a1167d8d05e1429] order 7
[stock] [67e9f93053f35a82304bbf56ce2a4aff-036dcae6af615e44] stock 7
```

Buscar esse número na ferramenta de logs mostra a requisição inteira, em todos os serviços.

### Quebra 1: o cliente criado à mão

```java
RestClient ok  = builder.build();       // RestClient.Builder, injetado pelo Spring
RestClient bad = RestClient.create();   // ninguém o instrumenta
```

Com o segundo, `stock` recebeu a chamada sem o cabeçalho e iniciou um trace **novo**, `dd1c63a6...`. As duas metades existem, e nada as liga. Nenhum erro, nenhum aviso. Injete sempre o builder.

### Quebra 2: outra thread

```
[7335decdf042479de03580c32f2b11a8-e5d416e59cf51dde] before
[                                                 ] in another thread
```

O contexto fica em um `ThreadLocal`, e `CompletableFuture.runAsync` usa uma thread que não sabe nada dele. Para o `@Async`, um bean resolve:

```java
@Bean
ContextPropagatingTaskDecorator taskDecorator() {
    return new ContextPropagatingTaskDecorator();
}
```

Com ele, a linha escrita pelo método `@Async` saiu com o mesmo identificador. No seu próprio código com executores, envolva o executor com `ContextExecutorService`.

### Quebra 3: a anotação que não fez nada

```java
@Observed(name = "pricing.calculate")
public int price(int id) { ... }
```

Cria um span e uma métrica para um método, e serve para etapas que não são HTTP. Na primeira execução, nenhum span apareceu, e nenhum erro também. Faltavam duas coisas:

```properties
management.observations.annotations.enabled=true
```

e o `spring-boot-starter-aspectj`, porque a anotação é aplicada por um aspecto. Aí veio o span `Pricing#price`. Vale a regra de sempre: uma chamada por `this` não passa pelo proxy.

### Amostragem

Guardar todos os traces é caro. O padrão do Spring é 10% (`0.1`). No paper do Dapper, um em cada 1.024 bastava para os serviços de grande volume, porque um problema que importa se repete.

A decisão é tomada no início e vale para a requisição inteira, então os serviços concordam. A desvantagem é que um erro raro pode estar entre os descartados. Um coletor do OpenTelemetry pode decidir no fim (**tail sampling**), guardando todos os que tiveram erro ou foram lentos.

### Métricas: a média engana

Um endpoint responde em menos de 1 ms, exceto em 1% das requisições, que levam 1 segundo:

| Medida | Valor |
|---|---|
| média | 10,8 ms |
| mediana (p50) | menos de 1 ms |
| p99,5 | cerca de 1 s |

A média não descreve nenhuma requisição que existiu. Peça o histograma, e calcule os percentis na ferramenta de monitoramento:

```properties
management.metrics.distribution.percentiles-histogram.http.server.requests=true
```

Custou 69 séries para um endpoint. Ligue para o que tem alerta ou meta.

### Cardinalidade: a tag que derruba o monitoramento

```java
meters.counter("orders.created", "user", userId).increment();   // não faça isto
```

Cada combinação diferente de tags é uma série temporal nova, mantida em memória na aplicação e no Prometheus.

| | Séries | Tamanho da página |
|---|---|---|
| antes | 382 | 67 KB |
| depois de 10.000 usuários | **10.526** | 386 KB |

Uma tag precisa ter poucos valores possíveis: status, tipo de pagamento, país. O que é único (usuário, pedido) vai no trace ou no log. É por isso que o Spring registra `/orders/{id}`, e não `/orders/7`.

### Quando o coletor cai

Com o coletor parado, a requisição respondeu 200 em 6 ms. O envio é feito em segundo plano, e os spans se perdem. É o comportamento certo: a observabilidade não pode derrubar o que observa. Mas monitore também o coletor, ou você só vai perceber no dia em que precisar.

## Trade-offs

- **Cada sinal responde a um tipo de pergunta.** A métrica é barata e diz *que* algo vai mal. O trace diz *onde*. O log diz *por quê*. Comece por métricas e pelo identificador do trace nos logs.
- **Automático ou manual.** A parte automática cobre HTTP, banco e mensageria. Spans manuais são para etapas de negócio. Com um por método, o trace fica impossível de ler.
- **Dados pessoais vazam com facilidade** para atributos e logs, em ferramentas que muita gente acessa. Decida o que pode entrar, e não registre corpos de requisição.
- **Os endpoints do actuator não são públicos.** Exponha só os necessários, em outra porta ou atrás de autenticação:
  ```properties
  management.server.port=9090
  ```
- **Um painel que ninguém olha é um custo.** Comece com poucos alertas, sobre sintomas (erros, latência), e não sobre cada causa.

## Documentation Links

- [Dapper, a Large-Scale Distributed Systems Tracing Infrastructure (Sigelman et al., Google, 2010)](https://research.google/pubs/dapper-a-large-scale-distributed-systems-tracing-infrastructure/) - paper
- [Spring Boot Reference: Observability](https://docs.spring.io/spring-boot/reference/actuator/observability.html) - doc
- [Spring Boot Reference: Tracing](https://docs.spring.io/spring-boot/reference/actuator/tracing.html) - doc
- [Spring Boot Reference: Metrics](https://docs.spring.io/spring-boot/reference/actuator/metrics.html) - doc
- [Micrometer: Observation](https://docs.micrometer.io/micrometer/reference/observation.html) - doc
- [Prometheus: Metric and Label Naming](https://prometheus.io/docs/practices/naming/) - doc
