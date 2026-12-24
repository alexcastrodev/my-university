---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Your system has an API, a site and a database. A new person joins the team. How many steps until everything runs on their computer? Starting the database, copying the connection, discovering the ports, starting each project in the right order...

**Aspire** puts this in a small project, written in C#. It is the conductor of the orchestra: it does not play, but tells each one when to come in. I ran a single command:

```text
after 11 s   http://localhost:5302/   ->   web says: hello from the API
```

The site called the API, and I did not write the address of the API anywhere.

## Use Cases

- Starting the whole system with one command on the computer of each person.
- Seeing logs, traces and metrics of all the services on one screen, without installing anything.
- Generating a Docker Compose or Kubernetes file from the same description.

## Deep Dive

I ran everything with Aspire 17.0.2 on .NET 10.0.16. In an image with only .NET 11, the application did not start: the template of 17.0.2 asks for .NET 10.

### If you have an older version

Until version 13, you wrote `builder.AddProject<Projects.Shop_Api>("api")`. In 17, this gives the warning `CS0618`, of obsolete, and the replacement asks for the path of the project: `AddDotnetProject("api", "../Shop.Api/Shop.Api.csproj")`. The migration is in the [Aspire 17 notes](https://aspire.dev/whats-new/aspire-17/).

### The AppHost: the conductor

```bash
dotnet new install Aspire.ProjectTemplates
dotnet new aspire -n Shop
```

It creates two projects, `Shop.AppHost` and `Shop.ServiceDefaults`. In the AppHost, you describe the system:

```csharp
var builder = DistributedApplication.CreateBuilder(args);

var ordersDb = builder.AddConnectionString("orders-db");

var api = builder.AddDotnetProject("api", "../Shop.Api/Shop.Api.csproj")
    .WithHttpHealthCheck("/health")
    .WithReference(ordersDb);

builder.AddDotnetProject("web", "../Shop.Web/Shop.Web.csproj")
    .WithReference(api)
    .WaitFor(api);

builder.Build().Run();
```

- `WithReference(api)`: the site needs to know where the API is;
- `WaitFor(api)`: only start the site when the API is healthy;
- `AddConnectionString`: the database already exists, and the value comes from the settings of the AppHost.

If you have Docker, `builder.AddPostgres("pg").AddDatabase("orders-db")` starts a database for you.

### In each service

```csharp
var builder = WebApplication.CreateBuilder(args);
builder.AddServiceDefaults();
builder.Services.AddHttpClient("api", c => c.BaseAddress = new("http://api"));

var app = builder.Build();
app.MapDefaultEndpoints();
app.MapGet("/", async (IHttpClientFactory http) =>
    "web says: " + await http.CreateClient("api").GetStringAsync("/hello"));
app.Run();
```

The address is `http://api`: the **name** given in the AppHost. When starting, Aspire gives the site an environment variable:

```text
services__api__http__0=http://localhost:5301
```

There is no magic. I started the two without Aspire, putting this variable by hand, and it worked the same. Without it, the call failed: `Name or service not known (api:80)`.

### ServiceDefaults: the same base for all

`AddServiceDefaults` is a common file, inside your project, which you can read and change. It turns on:

- logs, metrics and traces with [OpenTelemetry](opentelemetry-logs-metrics-and-traces);
- `/health` and `/alive`. **Only in development**: in `Production`, I received 404. For your server, map them yourself;
- the search for services by name;
- retries in each `HttpClient`. Be careful with payments: see [resilience](resilience-retries-timeouts-and-circuit-breakers).

### Running

```bash
dotnet run --project Shop.AppHost
```

A **dashboard** opens, with the state, the logs and the traces of all of them. The visit to the site appeared there as one trace with 3 steps, crossing the two services.

There is also a tool, installed with `dotnet tool install -g Aspire.Cli`. `aspire describe` shows the state, and `aspire stop` turns everything off.

### When nothing starts

I forgot the value of the connection. No error appeared, and the site never answered. `aspire describe` told why:

```text
api         Waiting
orders-db   ValueMissing
web         Waiting
```

The API was waiting for the value, and the site was waiting for the API. When everything stays still, look at who is first in the line.

### To production

With the package `Aspire.Hosting.Docker` and the line `builder.AddDockerComposeEnvironment("compose")`, I ran `aspire publish -o out`:

```yaml
web:
  image: "${WEB_IMAGE}"
  environment:
    HTTP_PORTS: "${WEB_PORT}"
    services__api__http__0: "http://api:${API_PORT}"
```

It uses the same variable. The images and passwords come empty in a `.env` file, for you to fill in. Read the result before using it: it is a starting point.

## Trade-offs

- **For a single project, it is too much.** It begins to be worth it with two services, or with a service plus a database and a cache.
- **It changes fast.** From 13 to 17, the main method changed. Set aside time to update.
- **It is not required in production.** You can use it only on the computer of the team, and continue with your deploy.

## Documentation Links

- [What is Aspire?, aspire.dev](https://aspire.dev/get-started/what-is-aspire/) (doc)
- [Service defaults, aspire.dev](https://aspire.dev/fundamentals/service-defaults/) (doc)
- [Telemetry, aspire.dev](https://aspire.dev/fundamentals/telemetry/) (doc)
- [Explore the Aspire dashboard, aspire.dev](https://aspire.dev/dashboard/explore/) (doc)
- [Deploy with Aspire, aspire.dev](https://aspire.dev/deployment/deploy-with-aspire/) (doc)
- [What's new in Aspire 13.4, Microsoft Aspire blog](https://devblogs.microsoft.com/aspire/whats-new-aspire-13-4/) (doc)
