---
version: 1.0
updatedAt: 2026-12-23
title: "Spring Cloud Gateway e Config"
summary: "Uma entrada única e a configuração no Git, com as lacunas dos padrões medidas: o X-User-Id forjado passa, uma chamada de 5 s não é cortada, um serviço fora do ar vira 500 em vez de 502, e um refresh muda @ConfigurationProperties mas não @Value. Com a correção de cada uma, testada."
---
## Objective

Com dez serviços, dois problemas aparecem em todos: quem recebe as requisições de fora, e onde fica a configuração. O **Spring Cloud Gateway** é uma entrada única que roteia para os serviços. O **Spring Cloud Config** serve a configuração de um repositório Git.

Os dois funcionam com poucas linhas, e os padrões deixam lacunas que só aparecem em produção. Este concept as encontra: um cabeçalho forjado que passa, uma chamada sem limite de tempo, um erro que diz 500 em vez de 504 e uma configuração que muda em só metade da aplicação.

As saídas vêm do Spring Boot 4.2.1 com o Spring Cloud 2026.0.1.

## Use Cases

- **Um endereço para muitos serviços**, com TLS, autenticação e limites em um lugar só.
- **Migrar um monólito em partes**, movendo uma rota por vez.
- **Mudar um valor em muitas instâncias** sem um novo build, com o histórico no Git.

## Deep Dive

### Uma rota

```yaml
# spring-cloud-starter-gateway-server-webmvc
spring:
  cloud:
    gateway:
      server:
        webmvc:
          routes:
            - id: orders
              uri: http://orders:8081
              predicates:
                - Path=/api/orders/**
              filters:
                - StripPrefix=2
```

`/api/orders/42` chega ao serviço como `/42`. Há duas versões do gateway: esta, sobre Spring MVC, e uma sobre WebFlux. Com virtual threads, a de MVC atende à maioria dos casos, e o código é código comum.

### Lacuna 1: o cabeçalho que o cliente inventa

É comum o gateway autenticar e dizer aos serviços quem é o usuário, em um cabeçalho como `X-User-Id`. A requisição foi feita de fora, com esse cabeçalho já preenchido:

```bash
curl -H 'X-User-Id: admin' https://shop.example/api/orders/echo
```

```
sem filtro:                               {"x-user-id": "admin", ...}
com RemoveRequestHeader=X-User-Id:        (o cabeçalho não chega)
```

Por padrão, o gateway **repassa** o que recebe. Remova todo cabeçalho em que os serviços confiam, antes de escrever o seu:

```yaml
filters:
  - RemoveRequestHeader=X-User-Id
```

Melhor ainda se o serviço não confiar em um cabeçalho: deixe que ele valide o token (`Authorization` também é repassado).

Com `X-Forwarded-For` é o contrário: o gateway só o envia se você disser quais proxies estão na frente dele, em `trusted-proxies`. Sem isso, o serviço não sabe o endereço do cliente.

### Lacuna 2: nenhum limite de tempo

O serviço foi alterado para levar 5 segundos:

| Configuração | Resposta do gateway |
|---|---|
| padrão | `200` em **5,0 s** |
| `spring.http.clients.read-timeout: 2s` | `500` em 2,1 s |

Sem um limite, um serviço lento segura no gateway as requisições de todos os outros. Configure sempre:

```yaml
spring:
  http:
    clients:
      connect-timeout: 1s
      read-timeout: 2s
```

### Lacuna 3: o erro errado

O limite funciona, e o status está errado. `500` diz que o gateway quebrou, e o alerta vai para a equipe errada. O mesmo acontece quando o serviço está fora do ar. Uma classe corrige:

```java
@RestControllerAdvice
class GatewayErrors {
    @ExceptionHandler
    ProblemDetail io(ResourceAccessException e) {
        var timeout = e.getCause() instanceof HttpTimeoutException
                   || e.getCause() instanceof SocketTimeoutException;
        return ProblemDetail.forStatus(timeout ? HttpStatus.GATEWAY_TIMEOUT : HttpStatus.BAD_GATEWAY);
    }
}
```

| Situação | Antes | Depois |
|---|---|---|
| serviço lento | `500` | `504` |
| serviço fora do ar | `500` | `502` |

### Configuração em um repositório Git

O servidor é uma aplicação com `spring-cloud-config-server` e `@EnableConfigServer`. Ele lê `orders.yml` do repositório e o serve em `/orders/default`. O cliente pede na inicialização:

```yaml
spring:
  application:
    name: orders
  config:
    import: "configserver:http://config:8888"
```

Se o servidor estiver fora do ar, a aplicação **não sobe**: `ConfigClientFailFastException`. Em geral isso é bom, já que subir com valores errados é pior. Com `optional:configserver:...`, ela sobe sem eles.

### Metade da aplicação muda

`fee.percent` foi de 5 para 9 no Git. Depois do commit, nada muda. Depois de um `POST /actuator/refresh`:

| Como o valor é lido | Antes | Depois |
|---|---|---|
| `@Value` em um bean comum | 5 | **5** |
| `@ConfigurationProperties` | 5 | 9 |
| `@Value` em um bean `@RefreshScope` | 5 | 9 |

O endpoint respondeu `["config.client.version","fee.percent"]`, como se tudo tivesse mudado. Na mesma aplicação, parte do código cobra 5% e a outra parte 9%. Use `@ConfigurationProperties` para o que pode mudar.

E o refresh é **por instância**. Com quatro réplicas, é preciso chamar as quatro (ou usar o Spring Cloud Bus). Nesse intervalo, elas respondem diferente.

### O gateway não é lugar de regras

Tudo passa por ele, então é tentador colocar ali um cálculo, uma composição de respostas, uma regra sobre um cliente. Em poucos meses ele é um monólito que toda equipe precisa mudar. Saltzer, Reed e Clark deram o argumento em 1984: o que só as pontas sabem fazer corretamente deve ser feito nas pontas. A autorização sobre um pedido é do serviço de pedidos.

## Trade-offs

- **É um ponto único de falha.** Mais de uma réplica, configuração simples e alertas próprios.
- **Mais um salto em cada requisição.** Alguns milissegundos, e mais um lugar para olhar quando algo dá errado. Propague o trace.
- **Talvez a plataforma já faça isso.** No Kubernetes, a Gateway API e um Ingress roteiam, terminam TLS e limitam. O Spring Cloud Gateway vale a pena quando o roteamento precisa de código Java.
- **O mesmo vale para a configuração.** `ConfigMap` e variáveis de ambiente, mudados por um deploy, dão a mesma versão a todas as réplicas e uma volta fácil. Prefira-os, a não ser que mudar sem deploy seja um requisito real.
- **Senhas não vão para esse Git.** Use um gerenciador de segredos, como o Vault. E exija autenticação no Config Server: por padrão, quem alcança a porta lê tudo.

## Documentation Links

- [End-to-End Arguments in System Design (Saltzer, Reed e Clark, ACM TOCS 1984)](https://doi.org/10.1145/357401.357402) - paper
- [Spring Cloud Gateway Reference](https://docs.spring.io/spring-cloud-gateway/reference/) - doc
- [Spring Cloud Config Reference](https://docs.spring.io/spring-cloud-config/reference/) - doc
