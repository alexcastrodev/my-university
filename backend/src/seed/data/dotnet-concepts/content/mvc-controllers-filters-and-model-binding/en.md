---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Two equal controllers. Only one has `[ApiController]`. I sent the same JSON to both:

```text
POST {"name":"pen","quantity":2}

With [ApiController]      200  {"name":"pen","quantity":2}
Without [ApiController]   200  {"name":null,"quantity":0}
```

The second one ignored the JSON, received an empty object, and said that everything was fine.

**Controllers** are the older way to write APIs in ASP.NET Core, and you will find them in many companies. This lesson shows the essential to work with them.

## Use Cases

- Giving maintenance to an API that already uses controllers.
- Understanding why "the object always arrives empty".
- Applying the same rule to several actions.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### The basic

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

Each public method with `[HttpGet]`, `[HttpPost]` and so on is an **action**.

### What [ApiController] does

| Situation | Without it | With it |
|---|---|---|
| JSON in the body | **Ignored** | Read |
| Invalid data | The action runs, 200 | **400, with the list of errors** |
| `NotFound()` | 404, empty | 404 with JSON |

Put it on every API controller. You can put it only once, for all of them: `[assembly: ApiController]`.

### Where each parameter comes from

It guesses well, but you can say it: `[FromRoute]`, `[FromQuery]`, `[FromBody]`, `[FromHeader]`, `[FromForm]`, `[FromServices]`.

Two surprises:

- **A number that did not come becomes 0**, without an error. With `[BindRequired] int page`, it is a 400.
- **Without `[ApiController]`, the form beats the URL.** I called `/items/prec/1` with `id=3` in the form, and the action received **3**. If you checked the permission of the 1, you have a problem.

### Do not receive the entity

The user class had `[BindNever]` in `IsAdmin`, which should prevent this:

```text
PUT {"name":"mallory","isAdmin":true}

Receiving User         {"name":"mallory","isAdmin":true}
Receiving UpdateUser   {"name":"mallory","isAdmin":false}
```

`[BindNever]` is not valid for JSON. The protection is to receive a [type with only what can be changed](dtos-and-the-api-contract):

```csharp
public record UpdateUser([Required] string Name);
```

### Filters: code around the action

```csharp
public class AuditFilter(ILogger<AuditFilter> log) : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        log.LogInformation("before");
        var result = await next();                       // runs the action
        log.LogInformation("after, error: {Error}", result.Exception?.GetType().Name ?? "none");
    }
}

builder.Services.AddScoped<AuditFilter>();

[ApiController, Route("api/orders"), ServiceFilter<AuditFilter>]
public class OrdersController : ControllerBase { }
```

| Request | What ran |
|---|---|
| Normal | before, action, after |
| The action fails | before, after with the error |
| Invalid data | **Nothing**: the 400 comes earlier |

There are other types of filter: authorization, resource, exception and result. For errors, prefer a [global handler](problem-details-and-global-exception-handling), which is also valid for what is outside the controllers.

### Controllers or minimal APIs?

For a new API, Microsoft recommends [minimal APIs](choosing-an-aspnet-core-application-model). But controllers continue being supported, and the two live together in the same application. There is no reason to rewrite what works.

### If you came from the old MVC

| Before (.NET Framework) | Today |
|---|---|
| `ApiController` (class) | `ControllerBase` + `[ApiController]` |
| `Global.asax` | `Program.cs` |
| `Web.config` | `appsettings.json` |
| HTTP modules | [Middleware](middleware-pipeline-and-program-cs) |
| `HttpContext.Current` | `IHttpContextAccessor` |

## Trade-offs

- **A lot happens by convention.** It is less code, and it is harder to discover why something arrived empty.
- **Controllers grow.** With many actions, each one brings its services in the constructor. Divide by subject.
- **A filter only sees the controllers.** For all the requests, use a middleware.

## Documentation Links

- [Create web APIs with ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/web-api/?view=aspnetcore-10.0) (doc)
- [Filters in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/controllers/filters?view=aspnetcore-10.0) (doc)
- [Model Binding in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/models/model-binding?view=aspnetcore-10.0) (doc)
- [Model validation in ASP.NET Core MVC and Razor Pages, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/models/validation?view=aspnetcore-10.0) (doc)
- [Controller action return types in ASP.NET Core web API, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/web-api/action-return-types?view=aspnetcore-10.0) (doc)
- [Migrate HTTP modules to ASP.NET Core middleware, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/migration/fx-to-core/areas/http-modules?view=aspnetcore-10.0) (doc)
