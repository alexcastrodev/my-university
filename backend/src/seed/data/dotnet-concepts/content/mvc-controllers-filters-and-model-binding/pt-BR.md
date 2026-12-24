---
version: 1.1
updatedAt: 2026-12-24
title: "Controllers MVC, filtros e model binding"
summary: "Faltava um atributo, e o controller respondeu 200 com tudo vazio. Como os controllers funcionam, o que o [ApiController] faz por você, e como quem chama pode virar administrador."
---
## Objective

Dois controllers iguais. Só um tem `[ApiController]`. Mandei o mesmo JSON para os dois:

```text
POST {"name":"pen","quantity":2}

Com [ApiController]   200  {"name":"pen","quantity":2}
Sem [ApiController]   200  {"name":null,"quantity":0}
```

O segundo ignorou o JSON, recebeu um objeto vazio, e disse que estava tudo bem.

**Controllers** são o jeito mais antigo de escrever APIs no ASP.NET Core, e você vai encontrá-los em muitas empresas. Esta lição mostra o essencial para trabalhar com eles.

## Use Cases

- Dar manutenção em uma API que já usa controllers.
- Entender por que "o objeto sempre chega vazio".
- Aplicar a mesma regra a várias ações.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### O básico

```csharp
builder.Services.AddControllers();
var app = builder.Build();
app.MapControllers();

public record CreateItem([Required] string? Name, [Range(1, 10)] int Quantity);

[ApiController, Route("api/items")]
public class ItemsController : ControllerBase
{
    [HttpGet("{id}")]
    public ActionResult<CreateItem> Get(int id) =>
        id == 0 ? NotFound() : new CreateItem("pen", id);

    [HttpPost]
    public object Create(CreateItem item) => item;
}
```

Cada método público com `[HttpGet]`, `[HttpPost]` e assim por diante é uma **ação**.

### O que o [ApiController] faz

| Situação | Sem ele | Com ele |
|---|---|---|
| JSON no corpo | **Ignorado** | Lido |
| Dados inválidos | A ação roda, 200 | **400, com a lista de erros** |
| `NotFound()` | 404, vazio | 404 com JSON |

Ponha em todo controller de API. Você pode pôr uma vez só, para todos: `[assembly: ApiController]`.

### De onde vem cada parâmetro

Ele adivinha bem, mas você pode dizer: `[FromRoute]`, `[FromQuery]`, `[FromBody]`, `[FromHeader]`, `[FromForm]`, `[FromServices]`.

Duas surpresas:

- **Um número que não veio vira 0**, sem erro. Com `[BindRequired] int page`, é um 400.
- **Sem `[ApiController]`, o formulário ganha da URL.** Chamei `/items/prec/1` com `id=3` no formulário, e a ação recebeu **3**. Se você conferiu a permissão do 1, tem um problema.

### Não receba a entidade

A classe do usuário tinha `[BindNever]` em `IsAdmin`, que deveria impedir isto:

```text
PUT {"name":"mallory","isAdmin":true}

Recebendo User         {"name":"mallory","isAdmin":true}
Recebendo UpdateUser   {"name":"mallory","isAdmin":false}
```

O `[BindNever]` não vale para JSON. A proteção é receber um [tipo com só o que pode ser mudado](dtos-and-the-api-contract):

```csharp
public record UpdateUser([Required] string Name);
```

### Filtros: código em volta da ação

```csharp
public class AuditFilter(ILogger<AuditFilter> log) : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        log.LogInformation("before");
        var result = await next();                       // roda a ação
        log.LogInformation("after, error: {Error}", result.Exception?.GetType().Name ?? "none");
    }
}

builder.Services.AddScoped<AuditFilter>();

[ApiController, Route("api/orders"), ServiceFilter<AuditFilter>]
public class OrdersController : ControllerBase { }
```

| Requisição | O que rodou |
|---|---|
| Normal | before, ação, after |
| A ação falha | before, after com o erro |
| Dados inválidos | **Nada**: o 400 vem antes |

Há outros tipos de filtro: de autorização, de recurso, de exceção e de resultado. Para erros, prefira um [tratador global](problem-details-and-global-exception-handling), que vale também para o que está fora dos controllers.

### Controllers ou minimal APIs?

Para uma API nova, a Microsoft recomenda [minimal APIs](choosing-an-aspnet-core-application-model). Mas os controllers continuam com suporte, e os dois convivem na mesma aplicação. Não há motivo para reescrever o que funciona.

### Se você veio do MVC antigo

| Antes (.NET Framework) | Hoje |
|---|---|
| `ApiController` (classe) | `ControllerBase` + `[ApiController]` |
| `Global.asax` | `Program.cs` |
| `Web.config` | `appsettings.json` |
| Módulos HTTP | [Middleware](middleware-pipeline-and-program-cs) |
| `HttpContext.Current` | `IHttpContextAccessor` |

## Trade-offs

- **Muita coisa acontece por convenção.** É menos código, e é mais difícil descobrir por que algo chegou vazio.
- **Controllers crescem.** Com muitas ações, cada uma traz os seus serviços no construtor. Divida por assunto.
- **Um filtro só vê os controllers.** Para todas as requisições, use um middleware.

## Documentation Links

- [Create web APIs with ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/web-api/?view=aspnetcore-10.0) (doc)
- [Filters in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/controllers/filters?view=aspnetcore-10.0) (doc)
- [Model Binding in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/models/model-binding?view=aspnetcore-10.0) (doc)
- [Model validation in ASP.NET Core MVC and Razor Pages, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/models/validation?view=aspnetcore-10.0) (doc)
- [Controller action return types in ASP.NET Core web API, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/web-api/action-return-types?view=aspnetcore-10.0) (doc)
- [Migrate HTTP modules to ASP.NET Core middleware, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/migration/fx-to-core/areas/http-modules?view=aspnetcore-10.0) (doc)
