---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

This code compiles, and has several problems:

```csharp
public class Orders
{
    public string Format(decimal value) => value.ToString();
    public async Task SaveAsync(CancellationToken ct)
    {
        await Task.Delay(10);
        try { int.Parse("x"); }
        catch (Exception ex) { throw ex; }
    }
}
```

It ignores the cancellation, loses the origin of the error (`throw ex`), and formats the number according to the language of the server. .NET already knows how to find all this, but **by default it only warns about one**:

| `AnalysisMode` | Warnings in my test file |
|---|---|
| Default | 1 |
| `Minimum` | 9 |
| `Recommended` | **13** |
| `All` | 18 |

These checkers are called **analyzers**. This lesson shows how to turn them on for the whole project, and how to make the pipeline refuse bad code.

## Use Cases

- Finding errors before the review.
- Having the same style in the whole team, without discussing it in each PR.
- Bringing an old project up to standard, bit by bit.

## Deep Dive

I repeated the counts on SDKs 10.0.405 and 11.0.101, and they were the same.

### A ready configuration

In `Directory.Build.props`, at the [root of the repository](sdk-style-projects-msbuild-and-directory-build-props):

```xml
<Project>
  <PropertyGroup>
    <Nullable>enable</Nullable>
    <AnalysisMode>Recommended</AnalysisMode>
    <EnforceCodeStyleInBuild>true</EnforceCodeStyleInBuild>
    <WarningsAsErrors>$(WarningsAsErrors);nullable</WarningsAsErrors>
  </PropertyGroup>
  <PropertyGroup Condition="'$(CI)' == 'true'">
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
</Project>
```

What it does:

- On your machine, the problems are **warnings**, and do not stop your work.
- In the pipeline, the variable `CI` exists, and they become **errors**. GitHub Actions already defines it.
- A possible `null` is always an error.

I prefer `Recommended`. The `All` mode adds rules that only make sense for libraries, such as asking for `ConfigureAwait` everywhere.

### Two families of rules

| Family | Example | Checked in the build? |
|---|---|---|
| **CA**: quality | `CA2200`: `throw ex` loses the origin | Yes |
| **IDE**: style | `IDE0161`: format of the namespace | **Only** with `EnforceCodeStyleInBuild` |

I tested the second: without this line, no style warning appeared in `dotnet build`, even when configured.

### Choosing rule by rule

In the `.editorconfig` file:

```ini
[*.cs]
csharp_style_namespace_declarations = file_scoped:warning
dotnet_diagnostic.CA1822.severity = none

[Legacy/**.cs]
dotnet_diagnostic.CA1305.severity = none
```

To ignore only one case, write the reason beside it:

```csharp
[SuppressMessage("Performance", "CA1822", Justification = "Replaced in the tests")]
```

### Correcting on its own

```bash
dotnet format                          # fixes what it can
dotnet format --verify-no-changes      # only checks: use it in the pipeline
```

The second ends with code 2 if there is something to fix, and the pipeline stops.

### A surprise with `TreatWarningsAsErrors`

It also counts the **security warnings of the packages**. I used an old package, and the build became an error: `NU1903`. So, one day the pipeline can stop without anybody changing the code, because a flaw was discovered that night.

If you do not want this:

```xml
<WarningsNotAsErrors>NU1901;NU1902;NU1903;NU1904</WarningsNotAsErrors>
```

But look at these warnings in another place, such as Dependabot.

## Trade-offs

- **In an old project, do not turn everything on at once**: hundreds of warnings make everybody ignore them all. Start with `nullable`, or with one folder.
- **A new SDK brings new rules**: fix it with `<AnalysisLevel>10.0</AnalysisLevel>`, and change it when you want.
- **`NoWarn` hides without leaving a trace**: prefer `SuppressMessage`, with the reason.
- **Analyzers do not replace tests**: they see the form of the code, and not whether the calculation is right.

## Documentation Links

- [Code analysis in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/overview) (doc)
- [Configure code analysis rules, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/configuration-options) (doc)
- [Configuration files for code analysis rules, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/configuration-files) (doc)
- [Suppress code analysis warnings, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/suppress-warnings) (doc)
- [MSBuild properties for Microsoft.NET.Sdk, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/project-sdk/msbuild-props) (doc)
- [dotnet format command, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-format) (doc)
