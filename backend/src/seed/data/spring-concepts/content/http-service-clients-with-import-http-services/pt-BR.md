---
version: 1.0
updatedAt: 2026-12-23
title: "Clientes HTTP declarativos com @ImportHttpServices"
summary: "Uma interface, uma anotação e o endereço nas propriedades: o cliente HTTP do Spring Framework 7. Com o que a conveniência esconde, medido: não há timeout de leitura por padrão, um endereço ausente só falha na primeira chamada, e um timeout não diz se o outro lado fez o trabalho."
---
## Objective

Chamar outro serviço costuma virar uma classe cheia de URLs, cabeçalhos e conversões. Com um **HTTP service client**, você escreve só uma interface, e o Spring cria a implementação. O Spring Framework 7 e o Boot 4 tiraram o último passo manual: `@ImportHttpServices` registra as interfaces, e o endereço e os timeouts ficam nas propriedades.

A conveniência tem um risco conhecido. Em "A Note on Distributed Computing" (1994), Waldo e colegas defenderam que uma chamada remota não deve ser disfarçada de local, porque a latência e a falha parcial não desaparecem. A interface parece um objeto comum, e não é. Este concept mostra como usá-la sem esquecer disso.

As saídas vêm de uma aplicação com Spring Boot 4.2.1 e Java 25.

## Use Cases

- **Consumir a API de outro time** com um contrato tipado.
- **Muitas chamadas ao mesmo serviço**, com o mesmo endereço, cabeçalhos e timeouts.
- **Substituir o `RestTemplate`**, depreciado e marcado para remoção.
- **Substituir o OpenFeign** sem uma dependência extra.

## Deep Dive

### A interface

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-restclient</artifactId>
</dependency>
```

```java
public interface StockClient {

    @GetExchange("/stock/{id}")
    Stock find(@PathVariable int id);

    @PostExchange("/stock/{id}/reservations")
    Reservation reserve(@PathVariable int id, @RequestBody ReservationRequest body);
}
```

```java
@SpringBootApplication
@ImportHttpServices(group = "stock", types = StockClient.class)
public class ShopApplication { }
```

```properties
spring.http.serviceclient.stock.base-url=https://stock.internal
```

`StockClient` agora é um bean, injetado pelo construtor como qualquer outro. O **grupo** é o nome que liga as interfaces à configuração. Para muitas interfaces, use `basePackages` em vez de `types`.

Se faltar o endereço, a aplicação **inicia normalmente** e falha na primeira chamada:

```
IllegalArgumentException: URI with undefined scheme
```

### O timeout que você precisa pedir

Um endpoint do outro serviço demorou 6 segundos:

| Configuração | Resultado |
|---|---|
| padrão | esperou todos os 6.008 ms |
| `read-timeout=1s` | `ResourceAccessException` depois de 1.018 ms |

Por padrão, não há limite de leitura. Se o outro serviço trava, as suas threads travam com ele. Defina os dois, sempre:

```properties
spring.http.serviceclient.stock.connect-timeout=500ms
spring.http.serviceclient.stock.read-timeout=1s
```

`spring.http.clients.read-timeout` define um valor para todos os clientes, e o grupo pode sobrescrevê-lo.

### Erros

Um 404 virou uma exceção:

```
HttpClientErrorException.NotFound: 404 Not Found: "{"status":404,"error":"Not Found",...}"
```

São três famílias diferentes, e cada uma pede uma resposta diferente:

| Exceção | O que aconteceu | Tentar de novo ajuda? |
|---|---|---|
| `HttpClientErrorException` (4xx) | a sua requisição está errada | não |
| `HttpServerErrorException` (5xx) | o outro lado falhou | talvez |
| `ResourceAccessException` | não veio resposta: timeout, conexão | talvez, e **o outro lado pode ter feito o trabalho** |

A última linha é a falha parcial do paper. Depois de um timeout em `reserve`, você não sabe se a reserva existe. Só repita se a operação for idempotente (veja `idempotency` e `resilience-retryable-concurrency-limit-and-circuit-breakers`).

Traduza na fronteira, para que o resto do código não saiba de HTTP:

```java
@Service
class StockGateway {

    private final StockClient client;

    StockGateway(StockClient client) { this.client = client; }

    Optional<Stock> find(int id) {
        try {
            return Optional.of(client.find(id));
        } catch (HttpClientErrorException.NotFound e) {
            return Optional.empty();
        }
    }
}
```

### Cabeçalhos e autenticação para um grupo

O que não cabe nas propriedades vai em um bean:

```java
@Bean
RestClientHttpServiceGroupConfigurer stockAuth(TokenProvider tokens) {
    return groups -> groups.filterByName("stock").forEachClient((group, builder) ->
            builder.requestInterceptor((request, body, execution) -> {
                request.getHeaders().setBearerAuth(tokens.current());
                return execution.execute(request, body);
            }));
}
```

Use um interceptor, e não `defaultHeader`, para um token que expira: `defaultHeader` é avaliado uma única vez, quando o cliente é criado.

Beans `RestClientCustomizer` também valem para esses clientes. No teste, um cabeçalho adicionado em um deles chegou na chamada feita pela interface.

## Trade-offs

- **Interface ou `RestClient` direto.** Para uma ou duas chamadas, o `RestClient` tem menos indireção. A interface compensa quando há várias para o mesmo serviço, ou quando ela documenta o contrato.
- **A interface esconde o custo.** `client.find(id)` dentro de um laço é uma chamada de rede por item. Dê um nome que deixe isso óbvio (`StockClient`, e não `StockRepository`), e procure um endpoint que aceite vários ids.
- **Escrito à mão ou gerado.** Se o outro serviço publica um documento OpenAPI, gerar o cliente evita erros de digitação e mostra as diferenças quando ele muda. Veja `openapi-generator-contract-first-code-generation-with-maven`.
- **Testar a interface com um mock não testa o HTTP.** Um caminho ou nome de campo errado passa. Tenha ao menos um teste contra um servidor HTTP de verdade, como o WireMock ou o `MockWebServer`.

## Documentation Links

- [A Note on Distributed Computing (Waldo, Wyant, Wollrath e Kendall, 1994)](https://doi.org/10.1007/3-540-62852-5_6) - paper
- [Spring Framework Reference: REST Clients](https://docs.spring.io/spring-framework/reference/integration/rest-clients.html) - doc
- [Spring Boot Reference: Calling REST Services](https://docs.spring.io/spring-boot/reference/io/rest-client.html) - doc
