---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

When two services of yours talk by JSON, each message repeats the names of the fields: `"price"`, `"price"`, `"price"`. And if somebody writes `"prise"`, you only discover it running.

In **gRPC**, both sides use the same contract, a `.proto` file. .NET creates the classes from it, and the messages travel with numbers in the place of names. For 100 products:

| Format | Size |
|---|---|
| JSON | 5,695 bytes |
| gRPC | **2,392 bytes** |

But the numbers have a price. I removed the `email` field, number 3, and used 3 for `phone`. A service that was still with the old contract read:

```text
email = '+351 900'
```

No error. The rule that avoids this is in the lesson.

## Use Cases

- Services of yours that talk to each other a lot.
- Sending many items little by little, in the same call.
- Services in different languages, with the same contract.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with version 2.85 of the package.

### The contract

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

In the project:

```xml
<ItemGroup>
  <PackageReference Include="Grpc.AspNetCore" Version="2.85.0" />
  <Protobuf Include="Protos/catalog.proto" GrpcServices="Both" />
</ItemGroup>
```

When compiling, .NET creates `Product`, `CatalogBase` for the server and `CatalogClient` for whoever calls.

### The server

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

gRPC needs HTTP/2. Without HTTPS, the port has to be **only** HTTP/2, as above. With both protocols on the same port without HTTPS, I received `HTTP_1_1_REQUIRED`.

### The client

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

`AddGrpcClient` keeps the connection open and uses it again. This matters:

| How | Time per call | Connections in 300 calls |
|---|---|---|
| A new channel each time | 0.50 ms | 300 |
| The same channel | 0.16 ms | 1 |

And it was on the same computer. By the real network, with HTTPS, the difference grows.

### Always give a deadline

I called a route that takes 2 seconds:

| | Waited |
|---|---|
| Without `deadline` | 2 s. If it froze, it would be forever |
| With `deadline` of 300 ms | 317 ms, and the `DeadlineExceeded` error |

The server also receives the warning, by `context.CancellationToken`. Pass it on, or it will continue working for nobody.

### Errors

Throw `RpcException` with a code: `InvalidArgument`, `NotFound`, `PermissionDenied`. Any other exception arrives as `Unknown`, without the message. It is good: I threw one with a secret, and it did not leak.

### Changing the contract

The number is the real name of the field. So:

- **new field**: a new number. The old side ignores it;
- **removed field**: retire the number, and nobody can use it again by mistake;
- **never** change the number or the type of a field.

```protobuf
message Customer {
  reserved 3;
  reserved "email";
  int32 id = 1;
  string name = 2;
  string phone = 4;
}
```

With `reserved`, whoever tries to use 3 receives an error when compiling.

### Little by little

With `returns (stream Product)`, the server sends as it gets ready. My three messages arrived at 3, 306 and 609 ms.

### And the browser?

The browser does not speak gRPC directly. With the package `Microsoft.AspNetCore.Grpc.JsonTranscoding`, the same service also answers JSON:

```protobuf
rpc GetProduct (ProductRequest) returns (Product) {
  option (google.api.http) = { get: "/v1/products/{id}" };
}
```

You write once, and serve both. I tested this part only on .NET 10.

## Trade-offs

- **You cannot read a message with your eyes**, nor test with common `curl`. There are tools, such as `grpcurl`.
- **For a public API, prefer JSON.** Everybody knows how to use it.
- **A common load balancer does not divide well.** As the connection is one and stays open, all the calls go to the same server. You need one that understands HTTP/2.

## Documentation Links

- [Overview for gRPC on .NET, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/grpc/?view=aspnetcore-10.0) (doc)
- [Call gRPC services with the .NET client, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/grpc/client?view=aspnetcore-10.0) (doc)
- [gRPC JSON transcoding in ASP.NET Core gRPC apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/grpc/json-transcoding?view=aspnetcore-10.0) (doc)
- [Reliable gRPC services with deadlines and cancellation, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/grpc/deadlines-cancellation?view=aspnetcore-10.0) (doc)
- [Error handling with gRPC on .NET, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/grpc/error-handling?view=aspnetcore-10.0) (doc)
- [Language Guide (proto 3), Protocol Buffers Documentation](https://protobuf.dev/programming-guides/proto3/) (doc)
