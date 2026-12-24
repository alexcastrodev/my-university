---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

When you type `dotnet new`, there are many types of web project. I created each one, to see what comes inside:

| Command | For | Files |
|---|---|---|
| `webapi` | API | 6 |
| `webapi --use-controllers` | API with controllers | 8 |
| `grpc` | Communication between your services | 7 |
| `webapp` | Site with Razor Pages | 19 |
| `mvc` | Site with MVC | 18 |
| `blazor` | Interactive site in C# | 22 |

(Without counting the 44 to 60 files of Bootstrap and jQuery that the sites bring.)

It looks like a big decision, but it is smaller than it seems: the server, the configuration, the login and the database are **the same** in all of them. You can even mix them.

## Use Cases

- Starting a new project.
- Adding interactive screens to an old site.
- Deciding between Blazor and React or Angular.

## Deep Dive

I created the projects with SDKs 10.0.405 and 11.0.101. Only the Blazor template changed: one more file in the 11.

### Four questions

1. **Who uses it is another program?** Minimal API.
2. **It is people, and your team only knows C#?** Blazor.
3. **It is people, and your team already knows React or Angular?** Keep them, with a minimal API behind.
4. **Is there already a site in MVC or Razor Pages?** Keep it. Add Blazor components only where you need them.

### Minimal API or controllers?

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

Microsoft recommends the first one for new projects. Controllers continue to be supported, and are better if you use OData or want to customize how the parameters are read. **You do not need to migrate.**

### The options for screens

| | Where it runs | Good for |
|---|---|---|
| Razor Pages | Server | Simple sites and forms, one file for each page |
| MVC | Server | Large sites, with many actions |
| Blazor | Server or browser | Interactive screens, without JavaScript |
| React, Angular, Vue | Browser | Teams that already know them |

### Mixing two in the same application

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

It works. But the answers may not be equal. I sent invalid data to both:

| | Format | Has `type` and `traceId`? |
|---|---|---|
| Controller | `application/problem+json` | Yes |
| Minimal API | `application/json` | **No** |

Whoever uses your API would need to deal with two formats. One line makes them equal:

```csharp
builder.Services.AddProblemDetails();
```

### And the others?

- **gRPC**: fast communication between services that are yours. Browsers cannot call it directly.
- **`worker`**: a program that runs in the background, without a site.
- **.NET MAUI**: applications for cell phones and computers.

## Trade-offs

- **The best one is usually the one that your team already knows.** The difference in performance rarely decides.
- **Blazor uses only one language, and has fewer ready components** than React.
- **Each model that you mix has its own rules.** Separate them by address: `/api` in one, `/admin` in another.
- **Delete what comes in the template and you will not use**, on the first day.

## Documentation Links

- [Choose an ASP.NET Core UI, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/tutorials/choose-web-ui) (doc)
- [APIs overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/apis) (doc)
- [Integrate ASP.NET Core Razor components with MVC or Razor Pages, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/integration) (doc)
- [ASP.NET Core Blazor hosting models, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/hosting-models) (doc)
- [Overview for gRPC on .NET, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/grpc/) (doc)
- [What is .NET MAUI?, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/maui/what-is-maui) (doc)
