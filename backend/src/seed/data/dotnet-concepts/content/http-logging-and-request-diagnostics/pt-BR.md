---
version: 1.1
updatedAt: 2026-12-24
title: "HTTP logging e diagnóstico de requisições"
summary: "Liguei o log para investigar um erro, e a senha do usuário ficou no arquivo. Como ver o que chega na sua API sem guardar o que não deve."
---
## Objective

Um login estava falhando, e liguei o log de tudo o que chega:

```text
Path: /login
Authorization: [Redacted]
RequestBody: {"user":"ana","password":"hunter2"}
StatusCode: 200
```

O .NET escondeu o cabeçalho `Authorization`, mas escreveu o corpo inteiro, **com a senha**. Agora ela está no arquivo, no backup do arquivo, e na ferramenta que lê os logs.

Esta lição mostra como ver as requisições com cuidado.

## Use Cases

- Descobrir por que um cliente recebe um 400.
- Ter uma lista de quem acessou o quê.
- Acompanhar uma requisição no meio de milhares.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### Ligando

```csharp
builder.Services.AddHttpLogging();

var app = builder.Build();
app.UseHttpLogging();
```

Só com isso, **nada aparece**. O modelo do projeto esconde as mensagens do ASP.NET Core abaixo de `Warning`, e estas são `Information`. Libere no `appsettings.json`:

```json
{
  "Logging": {
    "LogLevel": {
      "Microsoft.AspNetCore": "Warning",
      "Microsoft.AspNetCore.HttpLogging.HttpLoggingMiddleware": "Information"
    }
  }
}
```

### O que ele escreve

| | Padrão | `HttpLoggingFields.All` |
|---|---|---|
| Caminho, método, status | Sim | Sim |
| Cabeçalhos | Sim, os desconhecidos como `[Redacted]` | Igual |
| Duração | Não | Sim |
| **Corpos** | Não | **Sim, com tudo dentro** |
| O que vem depois do `?` | Não | **Não** |

O que vem depois do `?` fica de fora até no `All`, porque é comum haver um token ali. Para incluir, peça `RequestQuery`.

Uma boa escolha para o dia a dia, em uma mensagem só por requisição:

```csharp
builder.Services.AddHttpLogging(o =>
{
    o.LoggingFields = HttpLoggingFields.RequestMethod | HttpLoggingFields.RequestPath
                    | HttpLoggingFields.ResponseStatusCode | HttpLoggingFields.Duration;
    o.CombineLogs = true;
});
```

### Um erro que apareceu como 200

A minha rota lançou uma exceção. O cliente recebeu 500, e o log disse outra coisa:

| Ordem no `Program.cs` | O log diz |
|---|---|
| `UseExceptionHandler`, depois `UseHttpLogging` | **200** |
| `UseHttpLogging`, depois `UseExceptionHandler` | 500 |

Ponha o log **primeiro**. Assim ele vê a resposta já transformada em erro. Sem nenhum `UseExceptionHandler`, ele também diz 200.

### Desligando em uma rota

Um health check é chamado o tempo todo, e só enche o log:

```csharp
app.MapGet("/health", () => "ok").WithHttpLogging(HttpLoggingFields.None);
```

No meu teste, o `/health` não apareceu.

### O outro log guarda o "?"

Existe também o `AddW3CLogging`, que escreve arquivos em um formato que ferramentas antigas leem:

```text
GET /search ?q=segredo 200 6.6401
GET /health - 200 0.2427
```

Veja: aqui o `?q=segredo` **aparece**, e o `/health` também, mesmo desligado ali em cima. São dois sistemas separados, com padrões diferentes. Ele guarda também o endereço IP da pessoa, que em muitos países é um dado pessoal.

### Acompanhando uma requisição

Cada requisição tem um **trace id**. Ligue os escopos, e ele aparece em todas as linhas, inclusive nas suas:

```json
{ "Logging": { "Console": { "IncludeScopes": true } } }
```

```text
=> ... TraceId:0af7651916cd43dd8448eb211c80319c, ... => RequestPath:/api/orders ...
before
```

Se o cliente manda o cabeçalho `traceparent`, o mesmo número atravessa todos os serviços. É a base do [rastreamento distribuído](opentelemetry-logs-metrics-and-traces).

### Quando você precisa mesmo do corpo

1. Ligue em uma rota só, com `.WithHttpLogging(...)`.
2. Nunca em login, pagamento ou dados pessoais.
3. Use um limite pequeno: `o.RequestBodyLogLimit = 1024`.
4. Desligue quando terminar.

## Trade-offs

- **O limite não protege**: uma senha costuma caber nos primeiros 1.024 bytes.
- **A resposta vaza também**: se a rota devolve o que recebeu, esconder a entrada não adianta.
- **Custa tempo e disco.** Os corpos, principalmente. Em uma API muito movimentada, prefira [métricas](opentelemetry-logs-metrics-and-traces).

## Documentation Links

- [HTTP logging in .NET and ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/http-logging/) (doc)
- [W3CLogger in .NET and ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/w3c-logger/) (doc)
- [Logging in .NET and ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/logging/) (doc)
- [Compile-time logging source generation, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/logger-message-generator) (doc)
- [Data redaction in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/data-redaction) (doc)
- [Trace Context, W3C Recommendation](https://www.w3.org/TR/trace-context/) (doc)
