---
version: 1.1
updatedAt: 2026-12-24
title: "ILogger: categorias, níveis, filtros e escopos"
summary: "Um cifrão no lugar errado, e o número do pedido sumiu do log. Como escrever mensagens que você consegue buscar, escolher o que aparece sem publicar de novo, e não pagar pelo que ninguém lê."
---
## Objective

O log é o diário da aplicação. Você vai abri-lo no pior dia, com um cliente esperando, para responder: "o que aconteceu com o pedido 42?".

Estas duas linhas escrevem exatamente o mesmo texto:

```csharp
public class OrderService(ILogger<OrderService> logger)
{
    public void Place(int id, decimal total)
    {
        logger.LogInformation("Order {OrderId} placed, total {Total}", id, total);    // bom
        logger.LogInformation($"Order {id} placed, total {total}");                    // ruim
    }
}
```

Mas veja o que fica guardado ao lado do texto:

| | Texto | Campos |
|---|---|---|
| Primeira | Order 42 placed, total 9.9 | `OrderId=42`, `Total=9.9` |
| Segunda, com `$` | Order 42 placed, total 9.9 | **nenhum** |

Com a primeira, você pede à ferramenta de logs "tudo com `OrderId` 42". Com a segunda, só procurando no texto.

## Use Cases

- Descobrir o que aconteceu em produção.
- Ligar mais detalhes em uma parte do sistema, por alguns minutos.
- Diminuir a conta da ferramenta de logs.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### Os níveis

| Nível | Use para |
|---|---|
| `Debug` | detalhes para quem programa |
| `Information` | algo normal aconteceu |
| `Warning` | estranho, mas continuou |
| `Error` | esta operação falhou |
| `Critical` | a aplicação está em perigo |

Existe também o `Trace`, mais detalhado que o `Debug`.

### Escolhendo o que aparece

Cada logger tem uma **categoria**: com `ILogger<OrderService>`, ela é o nome completo da classe, como `Shop.Orders.OrderService`. Você escolhe pelo começo do nome, no `appsettings.json`:

```json
{
  "Logging": {
    "LogLevel": {
      "Default": "Warning",
      "Shop": "Information",
      "Shop.Payments": "Error"
    }
  }
}
```

Vence o nome mais comprido que encaixa:

| Categoria | A partir deste nível |
|---|---|
| `Shop.Orders.OrderService` | Information |
| `Shop.Payments.Card` | Error |
| `Other` | Warning |
| `Shopping.Cart` | **Information** |

A última é uma surpresa: "Shopping" começa com "Shop".

### Mudando sem publicar

Mudei o arquivo com a aplicação rodando, e o novo nível valeu em **0,3 segundo**. Em um contêiner, você pode usar uma variável, mas essa precisa de um reinício:

```bash
docker run -e Logging__LogLevel__Shop.Payments=Debug shop
```

### Escopos: escrevendo o número uma vez

Tudo dentro do `using` recebe o `OrderId`, mesmo sem citá-lo:

```csharp
using (logger.BeginScope(new Dictionary<string, object> { ["OrderId"] = id }))
{
    logger.LogInformation("Payment approved");
    logger.LogInformation("Email sent");
}
```

Para vê-lo no console, ligue o `IncludeScopes`:

```csharp
builder.Logging.AddJsonConsole(o => o.IncludeScopes = true);
```

### Exceções

```csharp
logger.LogError(exception, "Payment failed for {OrderId}", id);      // bom: com o lugar do erro
logger.LogError("Payment failed: " + exception.Message);             // ruim: só a mensagem
```

A exceção vai **primeiro**, fora do texto. Na segunda forma, você perde a linha onde aconteceu.

### Desligado, mas não de graça

Desliguei o `Debug` e o chamei um milhão de vezes:

| Como | Tempo por chamada | Memória |
|---|---|---|
| Com `$` | 217 ns | 104 bytes |
| Com campos | 105 ns | 96 bytes |
| Com `[LoggerMessage]` | **4 ns** | **0** |

Nas primeiras, o .NET prepara tudo para depois jogar fora. Em uma rota comum não faz diferença. Em código que roda o tempo todo, use a terceira:

```csharp
static partial class Log
{
    [LoggerMessage(LogLevel.Debug, "Order {OrderId} placed, total {Total}")]
    public static partial void Placed(ILogger logger, int orderId, decimal total);
}

Log.Placed(logger, id, total);
```

### O que nunca escrever

Senhas, tokens, números de cartão. E pense bem antes de escrever um e-mail ou um documento: muita gente lê o log, e ele fica guardado por muito tempo.

## Trade-offs

- **Log demais esconde o que importa**, e custa dinheiro. Se uma mensagem não ajudou ninguém em um ano, tire-a.
- **O log conta uma história por vez.** Para "quantos erros por minuto?" e "onde o tempo foi gasto?", existem as [métricas e os traces](opentelemetry-logs-metrics-and-traces).
- **O log do .NET não escreve em arquivo.** Em um contêiner, o console basta. Se você precisa de um arquivo, veja o [Serilog](structured-logging-with-serilog-and-log-sinks).

## Documentation Links

- [Logging in C# and .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/logging/overview) (doc)
- [Compile-time logging source generation, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/logging/source-generation) (doc)
- [Logging providers in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/logging/providers) (doc)
- [CA2254: Template should be a static expression, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/quality-rules/ca2254) (doc)
- [Data redaction in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/data-redaction) (doc)
- [Logging in .NET and ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/logging/?view=aspnetcore-10.0) (doc)
