---
version: 1.0
updatedAt: 2026-12-23
title: "Serviços gRPC com Spring"
summary: "Uma chamada remota que parece um método, e o que essa semelhança esconde. Medido no Spring Boot 4.2.1: o cliente desiste em 300 ms e o servidor faz os 20 passos até o fim, uma exceção vira UNKNOWN sem mensagem, e uma mensagem de 5 MB é recusada. Com as correções de cada um."
---
## Objective

O gRPC deixa um serviço chamar outro como se fosse um método: um arquivo `.proto` descreve as operações, e os dois lados geram o código. A ideia é de Birrell e Nelson, em 1984, e o aviso é tão antigo quanto ela: a chamada **parece** local, e não é. Ela pode demorar, falhar no meio ou rodar sem ninguém esperando a resposta.

Desde a versão 4.1, o Spring Boot configura o servidor e o cliente. Este concept monta um serviço e mede o que a semelhança com um método esconde: prazos, erros e limites de tamanho. As saídas vêm do Spring Boot 4.2.1.

## Use Cases

- **Chamadas entre serviços internos**, com um contrato conferido na compilação.
- **Muitas chamadas pequenas**, em que o tamanho e o tempo da conversão importam.
- **Streams**: um servidor que envia atualizações por uma conexão aberta.

## Deep Dive

### O contrato

```protobuf
// src/main/proto/stock.proto
syntax = "proto3";
package stock;
option java_package = "com.example.stock";
option java_multiple_files = true;

service Stock {
  rpc Get(StockRequest) returns (StockItem);
  rpc Watch(StockRequest) returns (stream StockItem);
}
message StockRequest { string sku = 1; }
message StockItem { string sku = 1; int32 quantity = 2; }
```

As dependências são `spring-boot-starter-grpc-server` e `spring-boot-starter-grpc-client`. O código é gerado pelo `io.github.ascopes:protobuf-maven-plugin`, cuja versão o Spring Boot já gerencia.

O número identifica o campo no que trafega, e não o nome. `StockItem` com `"A1"` e `7` ocupa **6 bytes**. O mesmo em JSON ocupa 25. Por isso um número nunca é reaproveitado: um campo removido vira `reserved 2;`.

### Servidor e cliente

```java
@Service
class StockService extends StockGrpc.StockImplBase {
    @Override
    public void get(StockRequest request, StreamObserver<StockItem> response) {
        response.onNext(find(request.getSku()));
        response.onCompleted();
    }
}
```

```java
@Bean
StockGrpc.StockBlockingStub stock(GrpcChannelFactory channels) {
    return StockGrpc.newBlockingStub(channels.createChannel("static://stock:9090"));
}
```

O servidor sobe na porta 9090, ao lado do HTTP, e já registra o serviço padrão de saúde.

### Toda chamada precisa de um prazo

Sem um, o cliente espera o quanto o servidor demorar. Com um:

```java
stock.withDeadlineAfter(300, TimeUnit.MILLISECONDS).get(request);
```

O serviço foi alterado para levar 2 segundos, em 20 passos de 100 ms:

| Servidor | O que o cliente vê | Passos feitos pelo servidor |
|---|---|---|
| não olha o prazo | `DEADLINE_EXCEEDED` em 302 ms | **20 de 20** |
| verifica o cancelamento | `DEADLINE_EXCEEDED` em 303 ms | **3 de 20** |

O cliente desiste e o servidor **continua trabalhando** para ninguém. Em uma sobrecarga, é isso que piora tudo: a fila fica cheia de respostas que ninguém espera. Em um trabalho longo, verifique:

```java
if (Context.current().isCancelled()) {
    return;
}
```

E o prazo viaja: se este serviço chama outro dentro do mesmo contexto, o tempo que resta vai junto.

### Erros: um status, e não uma exceção

O que o cliente recebe quando o código do servidor lança:

| No servidor | No cliente |
|---|---|
| `throw new IllegalStateException("...")` | `UNKNOWN`, sem mensagem |
| `throw new IllegalArgumentException("...")` | `UNKNOWN`, sem mensagem |
| `onError(Status.NOT_FOUND.withDescription("unknown sku")...)` | `NOT_FOUND`, `unknown sku` |

Esconder a mensagem é correto, já que ela poderia ter dados internos. Mas `UNKNOWN` não diz ao cliente se vale a pena tentar de novo. Um bean traduz as exceções do seu domínio:

```java
@Bean
GrpcExceptionHandler errors() {
    return e -> e instanceof IllegalArgumentException
        ? Status.INVALID_ARGUMENT.withDescription(e.getMessage()).asException()
        : null;
}
```

Com ele, a segunda linha vira `INVALID_ARGUMENT`. `null` quer dizer "não é minha", e passa para o próximo.

Só tente de novo em `UNAVAILABLE`, e só operações que podem ser repetidas. Depois de um `DEADLINE_EXCEEDED`, ninguém sabe se a operação aconteceu.

### O limite de 4 MB

Uma mensagem de 5 MB dá:

```
RESOURCE_EXHAUSTED: gRPC message exceeds maximum size 4194304: 5000005
```

Dá para aumentar com `spring.grpc.server.inbound.message.max-size`, e raramente se deve. Uma mensagem fica inteira na memória. Para conteúdo grande, use um stream com pedaços, ou mande o endereço de um arquivo.

### O balanceador que não balanceia

O gRPC usa HTTP/2, e mantém **uma conexão** com muitas chamadas dentro. Um balanceador que distribui conexões (como um `Service` do Kubernetes) manda todas as chamadas de um cliente para a mesma réplica, e uma réplica nova não recebe nada. Há três saídas: balancear no cliente com `dns:///` e `round_robin`, um proxy que entenda HTTP/2, ou um service mesh.

## Trade-offs

- **Não roda direto no navegador.** Precisa de um proxy (gRPC-Web). Para o público, REST continua sendo a língua comum.
- **É mais difícil de olhar.** O conteúdo é binário, e o `curl` não ajuda. Use o `grpcurl`, que precisa do `.proto` ou da reflexão. A reflexão vem desligada (`spring.grpc.server.reflection.enabled`): deixe assim em produção.
- **Dois lados, um contrato.** Acrescentar um campo é compatível. Mudar um tipo ou um número não é. Confira no CI, com uma ferramenta como o `buf breaking`.
- **O ganho nem sempre aparece.** Se o serviço passa 50 ms no banco, trocar JSON por protobuf muda pouco. O contrato e os prazos costumam ser razões melhores do que a velocidade.

## Documentation Links

- [Implementing Remote Procedure Calls (Birrell e Nelson, ACM TOCS 1984)](https://doi.org/10.1145/2080.357392) - paper
- [Spring Boot Reference: gRPC](https://docs.spring.io/spring-boot/reference/io/grpc.html) - doc
- [Spring gRPC Reference](https://docs.spring.io/spring-grpc/reference/) - doc
- [gRPC: Deadlines](https://grpc.io/docs/guides/deadlines/) - doc
