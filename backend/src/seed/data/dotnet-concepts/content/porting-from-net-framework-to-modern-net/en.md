---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Many systems still run on .NET Framework 4, which only exists on Windows. Migrating to modern .NET is almost always possible, but compiling does **not** prove that it works. I took old commands, compiled them for .NET 10 and ran them:

| Old command | Compiles? | When running |
|---|---|---|
| `AppDomain.CreateDomain` | With a warning | `PlatformNotSupportedException` |
| `Thread.Abort` | With a warning | `PlatformNotSupportedException` |
| `BinaryFormatter` | **Does not compile** | |
| `BeginInvoke` of a delegate | **Without any warning** | `PlatformNotSupportedException` |
| `Encoding.GetEncoding(1252)` | **Without any warning** | `NotSupportedException` |

The last two are the dangerous ones. This lesson shows what replaces each thing, and in which order to migrate.

## Use Cases

- Estimating the work of a migration.
- Reviewing one that "already compiles".
- Moving a system from Windows to Linux.

## Deep Dive

I ran everything with .NET 10 on a Mac. I cannot run .NET Framework here, so the old side comes from the documentation.

### What to use in its place

| Before | Now |
|---|---|
| `AppDomain` to isolate | Another process, or a container |
| `AppDomain` to load plugins | `AssemblyLoadContext` |
| Remoting | gRPC or HTTP |
| `BinaryFormatter` | JSON |
| `BeginInvoke` | `Task.Run` and `await` |
| WCF on the server | CoreWCF, or gRPC |
| Web Forms | There is no replacement: rewrite it, in Blazor or Razor Pages |

### Two that solve themselves in one line

Old encodings, such as Windows-1252, need to be registered:

```csharp
Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
```

And `ConfigurationManager` with `app.config` continues to work, with the package `System.Configuration.ConfigurationManager`.

### On Linux, there are more surprises

These compiled without a warning, and failed outside Windows:

- `new Bitmap(10, 10)`, from `System.Drawing`. Use another image library.
- The Windows registry (`Registry`).

If a part really is only for Windows, protect it with `OperatingSystem.IsWindows()`. And run the tests on the system where it will be in production.

### Old packages

A package made only for .NET Framework can still be installed, with the warning `NU1701`. It works until it uses something that no longer exists. Look for a newer version of the package first.

### The order

1. Still on .NET Framework, go up to 4.7.2 or newer, and update the packages.
2. Convert the `.csproj` files to the [new format](sdk-style-projects-msbuild-and-directory-build-props).
3. Start with the libraries that do not depend on others.
4. While the two worlds live together, compile them for both: `<TargetFrameworks>net48;net10.0</TargetFrameworks>`.
5. Leave the application for last.

For a large website, do not migrate everything at once. Put the new one in front of the old one, and move one page at a time.

## Trade-offs

- **Bit by bit costs more, and risks less**: for a while, there are two systems to take care of, with login and sessions in both.
- **`netstandard2.0` hides problems**: the library compiles for both sides, and may fail on only one.
- **Tests come first**: without them, you only discover the last two rows of the table in production.
- **Tools help, and do not solve it**: Microsoft today recommends the GitHub Copilot modernization agent. I did not test it.

## Documentation Links

- [Upgrade .NET apps overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/porting/) (doc)
- [Port from .NET Framework to .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/porting/framework-overview) (doc)
- [.NET Framework technologies unavailable on .NET 6+, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/porting/net-framework-tech-unavailable) (doc)
- [Analyze dependencies to port code, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/porting/third-party-deps) (doc)
- [Platform compatibility analyzer, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/analyzers/platform-compat-analyzer) (doc)
- [Use the Windows Compatibility Pack to port code, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/porting/windows-compat-pack) (doc)
- [Migrate from ASP.NET Framework to ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/migration/fx-to-core/) (doc)
