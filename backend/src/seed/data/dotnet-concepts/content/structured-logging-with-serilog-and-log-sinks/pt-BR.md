---
version: 1.1
updatedAt: 2026-12-24
title: "Logging estruturado com Serilog e sinks de log"
summary: "Uma letra errada na configuração, e a aplicação funcionou o dia inteiro sem escrever uma linha, e sem nenhum erro. Como usar o Serilog, o que ele faz melhor que o log do .NET, e como saber quando ele falha."
---
## Objective

O [log do .NET](ilogger-categories-levels-filtering-and-scopes) escreve no console, e é só. O **Serilog** é uma biblioteca que pega as mesmas mensagens e as entrega em outros lugares: um arquivo, uma ferramenta de logs, um banco. O seu código continua usando o `ILogger`; só o entregador muda.

Na configuração, escrevi `Consle` no lugar de `Console`:

| | Resultado |
|---|---|
| A aplicação iniciou? | sim |
| As rotas responderam? | sim |
| Linhas de log | **0** |
| Mensagem de erro | **nenhuma** |

O Serilog nunca derruba a sua aplicação por causa de um log. É uma boa escolha, mas você precisa saber ouvir as reclamações dele.

## Use Cases

- Escrever em um arquivo, com um novo a cada dia.
- Ter uma linha por requisição, e não quatro.
- Esconder dados pessoais no mesmo lugar para a aplicação inteira.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com o Serilog.AspNetCore 11.0.1.

### Ligando

```bash
dotnet add package Serilog.AspNetCore
```

```csharp
builder.Services.AddSerilog((services, logger) => logger
    .ReadFrom.Configuration(builder.Configuration)
    .Enrich.FromLogContext()
    .Destructure.ByTransforming<Customer>(c => new { c.Id, Email = c.Email[0] + "***" }));

var app = builder.Build();
app.UseSerilogRequestLogging();
```

Prefira a versão com o mesmo número do seu .NET. No .NET 10, a versão 11 trouxe um pacote que o compilador apontou como vulnerável (`NU1903`).

### Para onde vão as linhas

Cada destino se chama **sink**. Você os escolhe no `appsettings.json`:

```json
{
  "Serilog": {
    "MinimumLevel": {
      "Default": "Information",
      "Override": { "Microsoft.AspNetCore": "Warning" }
    },
    "WriteTo": [
      {
        "Name": "Console",
        "Args": { "formatter": "Serilog.Formatting.Compact.CompactJsonFormatter, Serilog.Formatting.Compact" }
      },
      {
        "Name": "File",
        "Args": { "path": "logs/shop-.log", "rollingInterval": "Day", "retainedFileCountLimit": 7 }
      }
    ]
  }
}
```

O arquivo muda todo dia, e só os últimos 7 ficam. Atenção: a seção antiga, `Logging`, não é mais usada. Os níveis agora ficam em `Serilog`.

### Ouvindo as reclamações

```csharp
Serilog.Debugging.SelfLog.Enable(Console.Error);
```

Ponha isto como a **primeira** linha do `Program.cs`. Com ela, o nome errado apareceu:

```text
Unable to find a method called Consle. Candidate methods are: ...
```

E apareceu também outra perda silenciosa: uma mensagem com dois campos e só um valor. A linha não saiu, e a rota continuou respondendo. O compilador avisa disso, com o `CA2017`: não desligue esse aviso.

### Uma linha por requisição

Por padrão, o .NET escreve 4 linhas para cada requisição, se você o deixa em `Information`. Com o `UseSerilogRequestLogging`, é só uma, com tudo:

```text
HTTP GET /orders/42 responded 200 in 4.8846 ms
```

### Campos que vão junto

```csharp
app.Use(async (context, next) =>
{
    using (LogContext.PushProperty("Tenant", context.Request.Headers["X-Tenant"].ToString()))
        await next(context);
});
```

Daqui para a frente, toda linha desta requisição tem o `Tenant`. E um veio sozinho: o **trace id**, que junta as linhas da mesma requisição, até entre serviços.

### Objetos: a arroba

| Escrevi | Ficou guardado |
|---|---|
| `{Customer}` | um texto, `Customer { Id = 5, Email = ana@example.com }` |
| `{@Customer}` | um objeto, com `Id` e `Email` separados |

A arroba é útil, e perigosa: ela leva **tudo** que há no objeto. Por isso a configuração acima tem um `ByTransforming`, que trocou o e-mail por `a***`.

Mas ele só vale com a arroba. Em `{Customer}`, o e-mail completo continuou aparecendo. Com dados pessoais, o mais seguro é escrever só o `Id`.

### Não perca as últimas linhas

Alguns sinks juntam as linhas e mandam em grupos. Se o programa fecha de repente, as últimas, que explicam o motivo, se perdem. Em uma aplicação web, o `AddSerilog` cuida disso em um fechamento normal. Em um programa de console, termine com `Log.CloseAndFlush()`.

## Trade-offs

- **É mais uma dependência.** Se você só escreve no console de um contêiner, o log do .NET basta.
- **Um arquivo dentro de um contêiner some com ele.** Lá, escreva no console, e deixe a plataforma recolher.
- **Para mandar a uma ferramenta de observabilidade**, considere o [OpenTelemetry](opentelemetry-logs-metrics-and-traces), que também leva métricas e traces.

## Documentation Links

- [Structured Data, Serilog wiki](https://github.com/serilog/serilog/wiki/Structured-Data) (doc)
- [serilog-aspnetcore, GitHub](https://github.com/serilog/serilog-aspnetcore) (doc)
- [serilog-settings-configuration, GitHub](https://github.com/serilog/serilog-settings-configuration) (doc)
- [serilog-sinks-file, GitHub](https://github.com/serilog/serilog-sinks-file) (doc)
- [serilog-formatting-compact, GitHub](https://github.com/serilog/serilog-formatting-compact) (doc)
- [serilog-sinks-opentelemetry, GitHub](https://github.com/serilog/serilog-sinks-opentelemetry) (doc)
- [Logging in C# and .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/logging/overview) (doc)
- [Data redaction in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/data-redaction) (doc)
