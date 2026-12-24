---
version: 1.2
updatedAt: 2026-12-24
title: "Serviços gRPC e JSON transcoding"
summary: "Troquei um campo por outro usando o mesmo número, e o telefone do cliente apareceu no lugar do e-mail, sem nenhum erro. O que é gRPC, quando vale a pena, e as regras para mudar um contrato."
---
## Objective

Quando dois serviços seus conversam por JSON, cada mensagem repete os nomes dos campos: `"price"`, `"price"`, `"price"`. E se alguém escreve `"prise"`, você só descobre rodando.

No **gRPC**, os dois lados usam o mesmo contrato, um arquivo `.proto`. O .NET cria as classes a partir dele, e as mensagens viajam com números no lugar dos nomes. Para 100 produtos:

| Formato | Tamanho |
|---|---|
| JSON | 5.695 bytes |
| gRPC | **2.392 bytes** |

Mas os números têm um preço. Tirei o campo `email`, número 3, e usei o 3 para `phone`. Um serviço que ainda estava com o contrato antigo leu:

```text
email = '+351 900'
```

Nenhum erro. A regra que evita isso está na lição.

## Use Cases

- Serviços seus que conversam muito entre si.
- Mandar muitos itens aos poucos, na mesma chamada.
- Serviços em linguagens diferentes, com o mesmo contrato.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com a versão 2.85 do pacote.

### O contrato

```protobuf
syntax = "proto3";
option csharp_namespace = "Shop";
package shop.v1;

service Catalog {
  rpc GetProduct (ProductRequest) returns (Product);
}

message ProductRequest { int32 id = 1; }

message Product {
  int32 id = 1;
  string name = 2;
  double price = 3;
  bool in_stock = 4;
}
```

No projeto:

```xml
<ItemGroup>
  <PackageReference Include="Grpc.AspNetCore" Version="2.85.0" />
  <Protobuf Include="Protos/catalog.proto" GrpcServices="Both" />
</ItemGroup>
```

Ao compilar, o .NET cria o `Product`, o `CatalogBase` para o servidor e o `CatalogClient` para quem chama.

### O servidor

```csharp
public class CatalogService : Catalog.CatalogBase
{
    public override async Task<Product> GetProduct(ProductRequest request, ServerCallContext context)
    {
        if (request.Id <= 0)
            throw new RpcException(new Status(StatusCode.InvalidArgument, "The id must be positive."));

        await Task.Delay(10, context.CancellationToken);
        return new Product { Id = request.Id, Name = "Shoes", Price = 59.9, InStock = true };
    }
}
```

```csharp
builder.WebHost.ConfigureKestrel(o =>
    o.ListenAnyIP(8080, l => l.Protocols = HttpProtocols.Http2));
builder.Services.AddGrpc();

var app = builder.Build();
app.MapGrpcService<CatalogService>();
```

O gRPC precisa de HTTP/2. Sem HTTPS, a porta tem de ser **só** HTTP/2, como acima. Com os dois protocolos na mesma porta sem HTTPS, recebi `HTTP_1_1_REQUIRED`.

### O cliente

```csharp
builder.Services.AddGrpcClient<Catalog.CatalogClient>(o => o.Address = new Uri("http://catalog:8080"));

app.MapGet("/products/{id:int}", async (int id, Catalog.CatalogClient catalog, CancellationToken ct) =>
{
    var product = await catalog.GetProductAsync(
        new ProductRequest { Id = id },
        deadline: DateTime.UtcNow.AddSeconds(2),
        cancellationToken: ct);
    return new { product.Id, product.Name, product.Price };
});
```

O `AddGrpcClient` mantém a conexão aberta e a usa de novo. Isso importa:

| Como | Tempo por chamada | Conexões em 300 chamadas |
|---|---|---|
| Um canal novo a cada vez | 0,50 ms | 300 |
| O mesmo canal | 0,16 ms | 1 |

E foi no mesmo computador. Pela rede de verdade, com HTTPS, a diferença cresce.

### Dê sempre um prazo

Chamei uma rota que leva 2 segundos:

| | Esperou |
|---|---|
| Sem `deadline` | 2 s. Se ela travasse, seria para sempre |
| Com `deadline` de 300 ms | 317 ms, e o erro `DeadlineExceeded` |

O servidor também recebe o aviso, pelo `context.CancellationToken`. Repasse-o, ou ele vai continuar trabalhando para ninguém.

### Erros

Lance `RpcException` com um código: `InvalidArgument`, `NotFound`, `PermissionDenied`. Qualquer outra exceção chega como `Unknown`, sem a mensagem. Isso é bom: lancei uma com um segredo, e ele não vazou.

### Mudando o contrato

O número é o nome de verdade do campo. Então:

- **campo novo**: um número novo. O lado antigo o ignora;
- **campo removido**: aposente o número, e ninguém consegue usá-lo de novo por engano;
- **nunca** mude o número ou o tipo de um campo.

```protobuf
message Customer {
  reserved 3;
  reserved "email";
  int32 id = 1;
  string name = 2;
  string phone = 4;
}
```

Com o `reserved`, quem tenta usar o 3 recebe um erro ao compilar.

### Aos poucos

Com `returns (stream Product)`, o servidor manda conforme fica pronto. As minhas três mensagens chegaram em 3, 306 e 609 ms.

### E o navegador?

O navegador não fala gRPC direto. Com o pacote `Microsoft.AspNetCore.Grpc.JsonTranscoding`, o mesmo serviço também responde JSON:

```protobuf
rpc GetProduct (ProductRequest) returns (Product) {
  option (google.api.http) = { get: "/v1/products/{id}" };
}
```

Você escreve uma vez, e atende os dois. Esta parte eu testei só no .NET 10.

## Trade-offs

- **Você não consegue ler uma mensagem a olho nu**, nem testar com o `curl` comum. Existem ferramentas, como o `grpcurl`.
- **Para uma API pública, prefira JSON.** Todo mundo sabe usar.
- **Um balanceador comum não divide bem.** Como a conexão é uma só e fica aberta, todas as chamadas vão ao mesmo servidor. Você precisa de um que entenda HTTP/2.

## Documentation Links

- [Overview for gRPC on .NET, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/grpc/?view=aspnetcore-10.0) (doc)
- [Call gRPC services with the .NET client, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/grpc/client?view=aspnetcore-10.0) (doc)
- [gRPC JSON transcoding in ASP.NET Core gRPC apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/grpc/json-transcoding?view=aspnetcore-10.0) (doc)
- [Reliable gRPC services with deadlines and cancellation, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/grpc/deadlines-cancellation?view=aspnetcore-10.0) (doc)
- [Error handling with gRPC on .NET, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/grpc/error-handling?view=aspnetcore-10.0) (doc)
- [Language Guide (proto 3), Protocol Buffers Documentation](https://protobuf.dev/programming-guides/proto3/) (doc)
