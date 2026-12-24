---
version: 1.2
updatedAt: 2026-12-24
title: "Escolhendo um Modelo de Aplicação no ASP.NET Core"
summary: "Minimal API, controllers, Razor Pages, MVC, Blazor ou gRPC? O que é cada um, como escolher com quatro perguntas, e o que acontece quando você mistura dois na mesma aplicação."
---
## Objective

Quando você digita `dotnet new`, há muitos tipos de projeto web. Criei cada um, para ver o que vem dentro:

| Comando | Para | Arquivos |
|---|---|---|
| `webapi` | API | 6 |
| `webapi --use-controllers` | API com controllers | 8 |
| `grpc` | Comunicação entre os seus serviços | 7 |
| `webapp` | Site com Razor Pages | 19 |
| `mvc` | Site com MVC | 18 |
| `blazor` | Site interativo em C# | 22 |

(Sem contar os 44 a 60 arquivos de Bootstrap e jQuery que os sites trazem.)

Parece uma decisão grande, mas é menor do que parece: o servidor, a configuração, o login e o banco são **os mesmos** em todos. Dá até para misturá-los.

## Use Cases

- Começar um projeto novo.
- Acrescentar telas interativas a um site antigo.
- Decidir entre Blazor e React ou Angular.

## Deep Dive

Criei os projetos com os SDKs 10.0.405 e 11.0.101. Só o modelo do Blazor mudou: um arquivo a mais no 11.

### Quatro perguntas

1. **Quem usa é outro programa?** Minimal API.
2. **São pessoas, e a sua equipe só sabe C#?** Blazor.
3. **São pessoas, e a sua equipe já sabe React ou Angular?** Fique com eles, com uma minimal API atrás.
4. **Já existe um site em MVC ou Razor Pages?** Mantenha. Acrescente componentes Blazor só onde precisar.

### Minimal API ou controllers?

```csharp
// minimal API
app.MapGet("/games/{id}", (int id) => ...);

// controller
[ApiController, Route("games")]
public class GamesController : ControllerBase
{
    [HttpGet("{id}")]
    public IActionResult Get(int id) => ...;
}
```

A Microsoft recomenda a primeira para projetos novos. Controllers continuam suportados, e são melhores se você usa OData ou quer personalizar como os parâmetros são lidos. **Você não precisa migrar.**

### As opções para telas

| | Onde roda | Bom para |
|---|---|---|
| Razor Pages | Servidor | Sites e formulários simples, um arquivo para cada página |
| MVC | Servidor | Sites grandes, com muitas ações |
| Blazor | Servidor ou navegador | Telas interativas, sem JavaScript |
| React, Angular, Vue | Navegador | Equipes que já os conhecem |

### Misturando dois na mesma aplicação

```csharp
app.MapPost("/minimal/orders", (Order order) => TypedResults.Ok(order));
app.MapControllers();

[ApiController, Route("controller/orders")]
public class OrdersController : ControllerBase
{
    [HttpPost]
    public IActionResult Post(Order order) => Ok(order);
}
```

Funciona. Mas as respostas podem não ser iguais. Mandei dados inválidos aos dois:

| | Formato | Tem `type` e `traceId`? |
|---|---|---|
| Controller | `application/problem+json` | Sim |
| Minimal API | `application/json` | **Não** |

Quem usa a sua API precisaria lidar com dois formatos. Uma linha os deixa iguais:

```csharp
builder.Services.AddProblemDetails();
```

### E os outros?

- **gRPC**: comunicação rápida entre serviços que são seus. Navegadores não conseguem chamá-lo direto.
- **`worker`**: um programa que roda em segundo plano, sem site.
- **.NET MAUI**: aplicativos para celular e computador.

## Trade-offs

- **O melhor costuma ser o que a sua equipe já conhece.** A diferença de desempenho raramente decide.
- **O Blazor usa uma linguagem só, e tem menos componentes prontos** que o React.
- **Cada modelo que você mistura tem regras próprias.** Separe-os por endereço: `/api` em um, `/admin` em outro.
- **Apague o que vem no modelo e você não vai usar**, no primeiro dia.

## Documentation Links

- [Choose an ASP.NET Core UI, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/tutorials/choose-web-ui) (doc)
- [APIs overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/apis) (doc)
- [Integrate ASP.NET Core Razor components with MVC or Razor Pages, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/integration) (doc)
- [ASP.NET Core Blazor hosting models, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/hosting-models) (doc)
- [Overview for gRPC on .NET, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/grpc/) (doc)
- [What is .NET MAUI?, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/maui/what-is-maui) (doc)
