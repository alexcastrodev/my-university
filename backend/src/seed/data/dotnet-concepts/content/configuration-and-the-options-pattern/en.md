---
version: 1.3
updatedAt: 2026-12-24
---
## Objective

The page size was in several places. Which one is valid? I added one at a time:

| I added | `PageSize` |
|---|---|
| `appsettings.json`, with 10 | 10 |
| `appsettings.Development.json`, with 11 | 11 |
| The variable `Store__PageSize=12` | **12** |

The last one read wins. This allows the same program to run on your machine and in production, changing only what is outside of it.

This lesson shows the order, how to read the values with safety, and where to keep passwords.

## Use Cases

- Using one database on your machine and another in production.
- Changing a value in a container without building again.
- Not putting passwords in Git.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1.

### The order

1. `appsettings.json`
2. `appsettings.{Environment}.json`
3. User secrets, only in `Development`
4. Environment variables
5. Command line

The lowest in the list wins. The environment comes from `ASPNETCORE_ENVIRONMENT`, and without it the value is `Production`.

In the variables, `:` becomes `__` (two underscores):

```bash
export ConnectionStrings__Store="Host=db;Database=store"
dotnet Shop.dll
```

### Which one won?

If the application "ignores" your change, ask it where the value came from:

```csharp
Console.WriteLine(app.Configuration.GetDebugView());
```

```text
PageSize=12 (EnvironmentVariablesConfigurationProvider)
```

Do not leave this in a route: it shows the passwords.

### Reading into a class

Reading by text is dangerous. `GetValue<int>("Nope")`, with a name that does not exist, gave **0**, without an error. Prefer a class:

```csharp
public class StoreOptions
{
    [Required] public string? Name { get; set; }
    [Range(1, 100)] public int PageSize { get; set; } = 20;
}

builder.Services.AddOptions<StoreOptions>()
    .BindConfiguration("Store")
    .ValidateDataAnnotations()
    .ValidateOnStart();
```

With `ValidateOnStart`, a wrong value does not let the application open. I put 500 in the page size:

```text
OptionsValidationException: DataAnnotation validation failed for 'StoreOptions' members:
'PageSize' with the error: 'The field PageSize must be between 1 and 100.'
```

It is much better than discovering it in the first client.

### Receiving it in your code

```csharp
app.MapGet("/info", (IOptions<StoreOptions> options) => options.Value.Name);
```

There are three ways. I changed the file with the application running. In my container, the change took up to 8 seconds to be noticed:

| Type | Value after the change |
|---|---|
| `IOptions<T>` | **The old one**, until restarting |
| `IOptionsSnapshot<T>` | The new one, in the next request |
| `IOptionsMonitor<T>` | The new one, and also works in singletons |

Use `IOptions<T>`, unless you need to change without restarting.

### Passwords

Never in `appsettings.json`, because it goes to Git. On your machine:

```bash
dotnet user-secrets init
dotnet user-secrets set "Payments:ApiKey" "test-key"
```

They stay in your user folder, outside the project, and without encryption. In production, use the environment or a vault, such as Azure Key Vault or the Secrets of Kubernetes.

## Trade-offs

- **An empty variable also wins**: with `Timeout=` in the environment, the 30 of the file became an empty text. To use the one of the file, remove the variable.
- **Many files by environment become confusing.** Leave the common values in the JSON, and what changes in each place in variables.
- **Environment variables can appear in error reports and in the list of processes.** For very sensitive passwords, use a vault.

## Lab

In this lab you get a library with three empty configuration spots: building `IConfiguration` from several sources, reading a required connection string safely and binding a section to a typed options class that is validated at startup. Your job is to implement all three. The core idea is to feel that configuration is a stack of sources where the last one wins, and that a missing or out-of-range setting should bring the application down at startup, not the first time someone uses the value.

**The scenario**

`AppConfiguration.Build` should behave like `WebApplication.CreateBuilder`: a base file, an optional environment file, environment variables and the command line, each overriding the previous one. The tests build configuration from in-memory JSON streams and start a real host, so the failure happens where it would in production.

- `AppConfiguration.cs`: `Build(baseJson, environmentJson, args)`, the `GSLAB_` environment variable prefix constant and the `GetRequiredConnectionString` extension.
- `StoreOptions.cs`: the options class for the `Store` section, with a required `Name` and a `PageSize` from 1 to 100 (default 20).
- `StoreOptionsRegistration.cs`: the `AddStoreOptions` method, still empty.

**What you will do, step by step**

1. **Stack the sources in the right order (TODO-00).** In `Build`, add, in increasing precedence: the base JSON, the environment JSON (when not null), environment variables with the `GSLAB_` prefix and the command-line arguments. A later source overrides an earlier one for the same key.
2. **Fail with a useful message (TODO-01).** In `GetRequiredConnectionString`, return the connection string by name and, when it is missing, throw an `InvalidOperationException` whose message contains the name, instead of returning `null`.
3. **Register the options with start-up validation (TODO-02).** In `AddStoreOptions`, register `StoreOptions` bound to the `Store` section, check its data annotations and make the check run when the host starts (not on first use). That way a missing `Name` or a `PageSize` of 500 stops the host from starting, with an `OptionsValidationException`.

**How you know you are done**

`dotnet test` is all green. You should be able to explain the precedence order of the four sources, why `PageSize` falls back to the default 20 when the key is absent and why validating at startup beats discovering the error at request time.

**Optional challenges**

- **TODO-03:** print `((IConfigurationRoot)configuration).GetDebugView()` in a test and find which provider supplied each key.
- **TODO-04:** replace `IOptions<StoreOptions>` with `IOptionsMonitor<StoreOptions>` in a test and change the in-memory source. What does each interface return afterwards?

**Prerequisites:** `IConfiguration` basics and JSON, dependency injection (`IServiceCollection`) and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. In the starter state the methods throw `NotImplementedException` and the tests fail, with the TODOs marked in comments in each file.

## Documentation Links

- [Configuration in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/configuration/) (doc)
- [Options pattern in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/configuration/options) (doc)
- [Use multiple environments in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/environments) (doc)
- [Safe storage of app secrets in development, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/app-secrets) (doc)
- [Options pattern in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/options) (doc)
