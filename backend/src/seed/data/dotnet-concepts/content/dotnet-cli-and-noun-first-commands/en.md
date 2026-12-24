---
version: 1.3
updatedAt: 2026-12-24
---
## Objective

Almost everything in .NET is done with a single program, `dotnet`. Since .NET 10, the commands for packages have a new order, with the **thing** first and the action afterwards:

| Before | Now |
|---|---|
| `dotnet add package Serilog` | `dotnet package add Serilog` |
| `dotnet list package` | `dotnet package list` |
| `dotnet remove package Serilog` | `dotnet package remove Serilog` |
| `dotnet add reference ../Lib` | `dotnet reference add ../Lib` |

The old ones continue to work. The new ones group everything, so `dotnet package --help` already shows what exists.

This lesson brings the day-to-day commands, and two that may surprise you.

## Use Cases

- Writing pipeline scripts.
- Having the same tools on all the machines of the team.
- Saving time when programming, with `dotnet watch`.

## Deep Dive

I ran the commands on SDKs 10.0 and 11.0.

### Those of every day

```bash
dotnet new webapi -n Shop          # create a project
dotnet build                       # compile
dotnet run                         # compile and run
dotnet test                        # run the tests
dotnet publish -c Release          # prepare it for the server
dotnet watch                       # run, and apply what you change
```

`dotnet watch` exchanges the code with the program **running**. In a test, I changed a text and it appeared without restarting. When the change is too large, it restarts on its own.

### Careful 1: `package update` updates a lot

```text
$ dotnet package update
    Updating Humanizer.Core 2.14.1 to 3.0.10.
```

It went from version 2 to 3, which may break your code. See first, and then choose:

```bash
dotnet package list --outdated          # what is old
dotnet package list --vulnerable        # what has a known flaw
dotnet package add Serilog --version 4.2.0
```

### Careful 2: `tool exec` downloads and runs

```bash
dotnet tool exec dotnetsay@2.1.7 -- hi        # or: dnx dotnetsay@2.1.7 -- hi
```

It runs a tool without installing it, like `npx`. In the recent SDKs (I tested 10.0.405 and 11.0.101), it does **not** ask for confirmation without a terminal. In other words, in the pipeline it runs code from the internet directly. Always write the version.

### Tools of the team

To have the same version for everybody, use a list in the repository:

```bash
dotnet new tool-manifest
dotnet tool install dotnet-ef
dotnet tool restore                # whoever clones the project runs only this
```

This creates a file `dotnet-tools.json`. Commit it.

### Changing a setting only this time

```bash
dotnet build -p:Version=1.2.3
```

It beats what is written in the project. To see the final value: `dotnet msbuild -getProperty:Version`.

### Only part of the solution

In a large solution, create a filter. It worked in 10.0.405 and in 11.0.101:

```bash
dotnet new slnf --parent-solution Shop.slnx --name Backend
dotnet sln Backend.slnf add src/Api/Api.csproj
dotnet build Backend.slnf
```

## Trade-offs

- **In scripts, use one form only**: the new one is easier to read. If somebody still uses SDK 9, keep the old one.
- **The commands change with the SDK**: fix the version with [global.json](dotnet-support-lifecycle-and-choosing-a-target), and the pipeline does not break on its own.
- **`-p:` is easy to forget**: whatever is permanent goes in the project.
- **`dotnet watch` does not replace a clean start**: before finishing, stop and run again.

## Documentation Links

- [.NET CLI overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/) (doc)
- [What's new in the SDK and tooling for .NET 10, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-10/sdk) (doc)
- [dotnet tool exec, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-tool-exec) (doc)
- [dotnet package update, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-package-update) (doc)
- [dotnet package download, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-package-download) (doc)
- [dotnet sln, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-sln) (doc)
- [What's new in the SDK and tooling for .NET 11, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/sdk) (doc)
- [dotnet watch, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-watch) (doc)
- [.NET tools overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/global-tools) (doc)
