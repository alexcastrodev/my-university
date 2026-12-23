---
version: 1.0
updatedAt: 2026-12-23
title: "Resiliência: @Retryable, @ConcurrencyLimit e circuit breaker"
summary: "Como tentar de novo sem derrubar a dependência: os recursos de resiliência do Spring Framework 7, o circuit breaker do Resilience4j, a ordem entre os dois, e por que três camadas de retry transformam uma requisição em 64 chamadas."
---
## Objective

Repetir uma chamada que falhou é a primeira ideia de todo mundo, e pode ser o que impede um sistema de se recuperar. Em 2021, Bronson e colegas descreveram as **falhas metaestáveis**: um problema pequeno inicia a sobrecarga, e algo no próprio sistema a mantém depois que o problema acabou. O primeiro exemplo deles é o retry. Um banco aguenta até 300 consultas por segundo e recebe 280. Uma falha de rede de 10 segundos acumula requisições, a latência sobe, cada requisição é repetida, e a carga vira 560. A rede voltou, e o banco não volta.

O Spring Framework 7 traz retry e limite de concorrência para o núcleo, com `@Retryable` e `@ConcurrencyLimit`. O circuit breaker continua vindo de uma biblioteca, como o Resilience4j. Este concept mostra como os três se encaixam, e como repetir sem causar o problema acima. As medições são do Spring Boot 4.2.1 e do Resilience4j 2.4.0. Para a teoria dos padrões, veja `circuit-breakers-and-bulkheads` na trilha de system design.

## Use Cases

- **Falhas curtas**: uma conexão que caiu, uma instância sendo trocada, um conflito de lock otimista.
- **Proteger uma dependência lenta** de receber mais chamadas do que aguenta.
- **Falhar rápido** quando um serviço está fora, em vez de prender threads até o timeout.
- **Responder com algo razoável**, como o último valor conhecido.

## Deep Dive

### Primeiro, o timeout

Nada do que vem a seguir funciona sem um limite de tempo. Sem timeout, uma chamada que trava não é uma falha: não há o que repetir nem o que contar. Defina timeout de conexão e de leitura em todos os clientes, antes do primeiro `@Retryable`.

### @Retryable

```java
@EnableResilientMethods
@SpringBootApplication
class Application {}

@Service
class RatesClient {
    @Retryable(
        includes = { ResourceAccessException.class, HttpServerErrorException.class },
        maxRetries = 3, delay = 100, multiplier = 2, jitter = 20)
    public Rate current(String currency) { ... }
}
```

Sem atributos, um método que sempre falha mostrou o comportamento padrão:

```
calls=4  3012ms
```

São 1 chamada e 3 repetições, com 1 segundo entre elas. Em uma requisição web, 3 segundos de espera é quase sempre demais, então defina os valores.

- **`delay`, `multiplier`**: o intervalo cresce a cada tentativa (100, 200, 400 ms).
- **`jitter`**: variação aleatória, para que clientes que falharam juntos não voltem juntos.
- **`includes`, `excludes`**: quais exceções merecem outra tentativa. Por padrão, todas. Com `excludes = IllegalArgumentException.class`, um argumento inválido fez só 1 chamada.

É aplicado por um proxy, então uma chamada por `this` não é repetida. Para repetir um bloco de código, sem proxy, existe o `RetryTemplate`.

### O que não deve ser repetido

- **Erros do cliente** (400, 401, 404, 422). A resposta será a mesma.
- **Operações que não são idempotentes.** Um timeout não quer dizer que a operação não aconteceu. Se o pagamento foi cobrado e a resposta se perdeu, o retry cobra de novo. Envie uma chave de idempotência, a mesma em todas as tentativas, e só então repita.
- **Quando o outro lado pediu tempo.** Em um 429 ou 503 com `Retry-After`, respeite o intervalo.

### Retries se multiplicam

O serviço A chama B, que chama C, e cada um repete 3 vezes. Com C fora do ar:

```
calls to the last service=64
```

São 4 × 4 × 4, para **uma** requisição de usuário. Escolha uma camada para repetir, em geral a mais próxima da falha ou a mais próxima do usuário, e deixe as outras apenas repassarem o erro.

### @ConcurrencyLimit

```java
@ConcurrencyLimit(3)
public Report generate(long id) { ... }
```

20 threads simultâneas, pico de 3 dentro do método. As outras esperam. É útil com virtual threads: com elas, o tamanho do pool de threads deixa de ser um limite acidental, e nada impede que 10.000 requisições cheguem à mesma dependência de uma vez.

O limite é por instância da aplicação. Com 5 instâncias, a dependência recebe até 15.

### Circuit breaker

Ele conta falhas, e quando são muitas, para de chamar por um tempo. A dependência:

```xml
<dependency>
    <groupId>io.github.resilience4j</groupId>
    <artifactId>resilience4j-spring-boot4</artifactId>
    <version>2.4.0</version>
</dependency>
```

```properties
resilience4j.circuitbreaker.configs.default.sliding-window-size=10
resilience4j.circuitbreaker.configs.default.minimum-number-of-calls=5
resilience4j.circuitbreaker.configs.default.failure-rate-threshold=50
resilience4j.circuitbreaker.configs.default.wait-duration-in-open-state=1s
resilience4j.circuitbreaker.configs.default.permitted-number-of-calls-in-half-open-state=3
```

```java
@CircuitBreaker(name = "rates", fallbackMethod = "lastKnown")
public String current() { ... }

String lastKnown(CallNotPermittedException e) { return cachedRate; }
```

Um serviço que leva 200 ms para falhar, chamado em sequência:

| Chamada | Tempo | Estado depois |
|---|---|---|
| 1 a 4 | cerca de 210 ms, erro | `CLOSED` |
| 5 | 207 ms, erro | `OPEN` |
| 6 e 7 | **0 a 1 ms**, `CallNotPermittedException` | `OPEN` |
| 8 e 9, 1 s depois, serviço de volta | 0 a 3 ms, sucesso | `HALF_OPEN` |
| 10 | sucesso | `CLOSED` |

Nas chamadas 6 e 7 o serviço remoto não foi tocado. Esse é o ganho dos dois lados: quem chama não espera, e quem está se recuperando ganha uma folga. Nos termos do paper, o circuit breaker remove o efeito que sustenta a falha.

O método de fallback tem a mesma assinatura mais a exceção. Declare a mais específica possível: com `Exception`, um bug seu também é respondido com o valor antigo, e ninguém fica sabendo.

### Retry e circuit breaker juntos

Com `@Retryable` por fora e `@CircuitBreaker` por dentro, cada tentativa conta para o breaker:

```
882ms  timeout                      CLOSED  remote=4
246ms  CallNotPermittedException    OPEN    remote=5
 34ms  CallNotPermittedException    OPEN    remote=5
```

Na terceira chamada o remoto não foi tocado, mas o retry insistiu contra um circuito aberto, e é daí que vêm os 34 ms. Com um intervalo de 1 segundo seriam 3 segundos desperdiçados. Exclua essa exceção do retry:

```java
@Retryable(excludes = CallNotPermittedException.class, delay = 100)
@CircuitBreaker(name = "rates")
```

## Trade-offs

- **Um retry gasta a capacidade dos outros.** Use poucos (1 a 3), com intervalo crescente e jitter. Se a dependência está sobrecarregada, repetir piora.
- **O circuit breaker precisa de tráfego.** Com poucas chamadas por minuto, a janela demora a encher e ele abre tarde. Nesse caso, um timeout curto faz mais.
- **Um breaker para cada dependência.** Dividir um entre dois serviços faz a falha de um bloquear o outro.
- **O fallback é uma decisão de produto.** Mostrar a cotação de ontem pode servir em um relatório e ser inaceitável em uma compra. Pergunte, e deixe isso visível para o usuário.
- **Teste a falha.** Tudo isso só roda no dia ruim. Um teste que faz a dependência falhar é a única forma de saber que a configuração está certa:
  ```java
  assertThat(circuitBreakers.circuitBreaker("rates").getState()).isEqualTo(State.OPEN);
  ```
- **Acompanhe os números.** Sem uma métrica de repetições e do estado do breaker, uma dependência degradada passa por normal.

## Documentation Links

- [Metastable Failures in Distributed Systems (Bronson et al., HotOS 2021)](https://doi.org/10.1145/3458336.3465286) - paper
- [Spring Framework Reference: Resilience Features](https://docs.spring.io/spring-framework/reference/core/resilience.html) - doc
- [Resilience4j: CircuitBreaker](https://resilience4j.readme.io/docs/circuitbreaker) - doc
- [Timeouts, retries, and backoff with jitter (Amazon Builders' Library)](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) - doc
- [Addressing Cascading Failures (Google SRE Book)](https://sre.google/sre-book/addressing-cascading-failures/) - doc
