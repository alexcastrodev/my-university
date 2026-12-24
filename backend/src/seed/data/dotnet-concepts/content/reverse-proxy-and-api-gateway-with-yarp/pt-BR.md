---
version: 1.1
updatedAt: 2026-12-24
title: "Reverse proxy e API gateway com YARP"
summary: "Um dos dois servidores estava desligado, e metade dos clientes recebeu erro. Com uma verificação, nenhum. Como pôr uma porta única na frente de vários serviços com o YARP, a biblioteca do .NET para isso."
---
## Objective

Um prédio com muitas empresas tem uma recepção. O visitante não precisa saber em que andar cada uma fica: diz quem procura, e a recepcionista encaminha.

Um **gateway** é essa recepção para os seus serviços. O cliente conhece um endereço só, e ele decide quem atende. No .NET, você faz um com o **YARP**.

A recepcionista também precisa saber quem saiu para o almoço. Desliguei um de dois servidores e fiz 100 pedidos:

| Configuração | Erros |
|---|---|
| Sem verificação | **50** |
| Verificação passiva (percebe pelos erros) | 10 |
| Verificação ativa (pergunta de tempos em tempos) | **0** |

## Use Cases

- Um endereço só para vários serviços.
- Levar um sistema antigo para um novo aos poucos, uma rota por vez.
- Exigir login e limites em um lugar só.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com o YARP 2.3.

### Um gateway em quatro linhas

```bash
dotnet add package Yarp.ReverseProxy
```

```csharp
builder.Services.AddReverseProxy()
    .LoadFromConfig(builder.Configuration.GetSection("ReverseProxy"));

var app = builder.Build();
app.MapReverseProxy();
```

O resto fica no `appsettings.json`:

```json
{
  "ReverseProxy": {
    "Routes": {
      "orders": {
        "ClusterId": "orders",
        "Match": { "Path": "/orders/{**rest}" },
        "Transforms": [ { "PathRemovePrefix": "/orders" } ]
      }
    },
    "Clusters": {
      "orders": {
        "HttpRequest": { "ActivityTimeout": "00:00:10" },
        "HealthCheck": {
          "Passive": { "Enabled": true },
          "Active": { "Enabled": true, "Interval": "00:00:05", "Timeout": "00:00:02", "Path": "/health/ready" }
        },
        "Destinations": {
          "a": { "Address": "http://orders-1:8080/" },
          "b": { "Address": "http://orders-2:8080/" }
        }
      }
    }
  }
}
```

- **rota** (route): quais endereços, e para que grupo vão;
- **cluster**: o grupo de servidores que atende.

Chamei `/orders/42`, e o serviço recebeu `/42`: o `PathRemovePrefix` tirou o começo. O que não encaixa em nenhuma rota recebe 404.

### As duas verificações

**Passiva**: olha os pedidos de verdade. Dez clientes receberam erro até ela perceber. Não custa nada.

**Ativa**: chama `/health/ready` a cada 5 segundos. Também tira um servidor que está ligado mas [diz que não pode atender](health-checks-liveness-and-readiness).

Ligue as duas. A ativa evita a maioria dos erros, e a passiva cobre o intervalo entre duas perguntas.

### Quem atende?

Deixei um dos dois servidores lento (150 ms) e mandei 60 pedidos:

| Política | Rápido | Lento |
|---|---|---|
| `PowerOfTwoChoices` (o padrão) | 54 | 6 |
| `RoundRobin` (um para cada) | 30 | 30 |

O padrão sorteia dois e escolhe o menos ocupado. Deixe assim.

### Quando demora

O serviço levou 3 segundos, e eu tinha posto o limite em 1. O cliente recebeu um **504** em 1 segundo. Sem a configuração, o padrão é de 100 segundos: ninguém espera tanto.

### Quem era o cliente?

Para o serviço, todos os pedidos vêm do gateway. O endereço de verdade vai em um cabeçalho, o `X-Forwarded-For`, que o YARP escreve sozinho. Para o serviço acreditar nele, veja [o Kestrel atrás de um proxy](kestrel-iis-and-hosting-models).

### Login e limites na porta

As rotas aceitam as regras do ASP.NET Core, pelo nome:

```json
"orders": {
  "ClusterId": "orders",
  "AuthorizationPolicy": "logged-in",
  "RateLimiterPolicy": "per-client",
  "Match": { "Path": "/orders/{**rest}" }
}
```

Quem é recusado nem chega ao serviço. Mas o serviço precisa conferir também. Se alguém descobre o endereço dele e entra pelos fundos, a recepção não ajuda.

### Mudando sem parar

Em um teste no .NET 10, mudei o arquivo com o gateway rodando, e a rota nova passou a funcionar em 0,3 segundo. É prático, e perigoso: um erro também passa a funcionar em 0,3 segundo.

## Trade-offs

- **Se o gateway cai, cai tudo.** Tenha pelo menos dois.
- **Não ponha regra de negócio nele.** Ele encaminha. Se começa a calcular desconto, você tem um sistema escondido.
- **Se você só quer dividir a carga**, um nginx, ou o balanceador da sua nuvem, basta. O YARP vale quando você quer escrever regras em C#.

## Documentation Links

- [YARP documentation, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/yarp-overview?view=aspnetcore-10.0) (doc)
- [YARP configuration files](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/config-files?view=aspnetcore-10.0) (doc)
- [YARP request and response transforms](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/transforms?view=aspnetcore-10.0) (doc)
- [YARP load balancing](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/load-balancing?view=aspnetcore-10.0) (doc)
- [YARP destination health checks](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/dests-health-checks?view=aspnetcore-10.0) (doc)
- [YARP rate limiting](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/rate-limiting?view=aspnetcore-10.0) (doc)
- [YARP authentication and authorization](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/authn-authz?view=aspnetcore-10.0) (doc)
- [YARP direct forwarding](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/servers/yarp/direct-forwarding?view=aspnetcore-10.0) (doc)
- [dotnet/yarp, GitHub](https://github.com/dotnet/yarp) (doc)
