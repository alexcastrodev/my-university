---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A company has an internal package, `Contoso.Internal` 1.0.0. Somebody publishes, in the public source, a package with the **same name** and version 9.9.9. I reproduced this with two local folders:

```text
without protection:  Contoso.Internal 9.9.9   <- the one of the stranger
with protection:     Contoso.Internal 1.0.0
```

This attack is called **dependency confusion**: the project asked for the newest one (`*`), and NuGet looked in all the sources.

This lesson shows two configurations that every solution with several projects should have: one file with **all the versions**, and a rule of **where each package comes from**.

## Use Cases

- Many projects, each one with a different version of the same library.
- Correcting a package with a flaw in only one place.
- Using a private source together with nuget.org.

## Deep Dive

I ran everything on SDKs 10.0.405 and 11.0.101.

### All the versions in one file

Create `Directory.Packages.props` at the root of the repository:

```xml
<Project>
  <PropertyGroup>
    <ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally>
  </PropertyGroup>
  <ItemGroup>
    <PackageVersion Include="Serilog" Version="4.2.0" />
    <PackageVersion Include="Serilog.Sinks.Console" Version="6.0.0" />
  </ItemGroup>
</Project>
```

In the projects, leave only the name:

```xml
<PackageReference Include="Serilog" />
```

The two most common errors:

| Error | What happened |
|---|---|
| `NU1008` | A project still has `Version`. Take it out |
| `NU1010` | The package is not in the central file. Add it |

If a project really needs another version, use `VersionOverride="4.0.0"`. It works, and should be rare.

### Correcting a package that you did not ask for

`Serilog.Sinks.Console` brings `Serilog` 4.0.0 with it. Suppose that this version had a flaw. With one more line in the central file:

```xml
<CentralPackageTransitivePinningEnabled>true</CentralPackageTransitivePinningEnabled>
```

The central version is also valid for packages brought by others:

| | Serilog that arrived |
|---|---|
| Without the line | 4.0.0 |
| With the line | **4.2.0** |

### Where each package comes from

In `nuget.config`:

```xml
<packageSourceMapping>
  <packageSource key="internal">
    <package pattern="Contoso.*" />
  </packageSource>
  <packageSource key="nuget.org">
    <package pattern="*" />
  </packageSource>
</packageSourceMapping>
```

Now `Contoso.*` can only come from the internal source, and the rest from nuget.org. The most specific rule wins.

If a package fits no rule, the error is `NU1100`, with the text `PackageSourceMapping is enabled`.

### Careful: the packages that you already have

NuGet keeps the downloaded packages in a folder on your machine. I turned the rule on **after** having received the wrong package:

| What I did | What stayed |
|---|---|
| `dotnet restore` | Still the 9.9.9: "up to date" |
| `dotnet restore --force`, asking for `*` | 1.0.0 |
| `--force`, with 9.9.9 written in the project | **Still the 9.9.9**, from the folder |
| The same, with an empty folder | Error, as it should |

In other words, the rule is only checked when **downloading**. When you turn it on, clean the folder with `dotnet nuget locals global-packages --clear`. And in the pipeline, start with it empty.

## Trade-offs

- **One version for all**: updating is a single line, and it can break ten projects at the same time.
- **`VersionOverride` brings the mess back**: to forbid it, use `CentralPackageVersionOverrideEnabled` with `false`.
- **In a library that you publish**, transitive pinning puts more dependencies in your package. Use it in applications.
- **Reserve your prefix on nuget.org** as well, if you can. So nobody publishes with the name of your company.

## Lab

In this lab you write the files that turn dependency handling into repository policy: a `Directory.Packages.props` that centralizes versions, projects that reference packages without a version, and a `nuget.config` with package source mapping. You receive the `PackageFiles` and `SourceMapping` classes with methods that throw `NotImplementedException`; each one returns the text of a file, and at the end you apply the source mapping resolution rule yourself. The core idea is to see that the version stops living in the `.csproj` and that each package can only come from the source the mapping allows.

**The scenario**

The problem is keeping versions consistent across many projects and preventing an internal package from being pulled from a public feed.

- `src/CentralPackageManagementLab/PackageFiles.cs`: generates `Directory.Packages.props`, the `.csproj`, the nested version, the props with `GlobalPackageReference` and (optionally) the transitive pinning one.
- `src/CentralPackageManagementLab/SourceMapping.cs`: generates the `nuget.config` and applies the pattern matching rule.

The MSBuild files are evaluated with `dotnet msbuild <project> -getItem:... -getProperty:...`, with no restore and no network. Source mapping is only resolved by NuGet at restore time and cannot be evaluated offline, so the tests parse the XML and use your `SourceMapping.Resolve`.

**What you will do, step by step**

1. **Turn CPM on (TODO-00).** In `DirectoryPackagesProps`, set `ManagePackageVersionsCentrally` to `true` and declare one `PackageVersion Include Version` per dictionary entry.
2. **Reference without a version (TODO-01).** In `ProjectFile`, generate a `Microsoft.NET.Sdk` `net10.0` project with one `PackageReference` per id and no `Version` attribute. For the ids in `versionOverrides`, use `VersionOverride`.
3. **Nested props (TODO-02).** In `NestedDirectoryPackagesProps`, import the parent file with `GetPathOfFileAbove` (MSBuild only imports the nearest one) and add your own `PackageVersion` items.
4. **Global packages (TODO-03).** In `GlobalPackagesProps`, add `GlobalPackageReference` on top of what already exists. Those packages reach every project as build-only dependencies.
5. **Write the nuget.config (TODO-04).** In `NuGetConfig`, start with `<clear />`, list `<add key value />` under `packageSources` and generate a `<packageSource key>` with `<package pattern>` for each mapping.
6. **Apply the rule (TODO-05).** In `Resolve`, return the allowed source for an id: an exact id beats a prefix, a longer prefix beats a shorter one, `*` is the weakest, and with no match the result is null. Ids compare case-insensitively.

**How you know you are done**

`dotnet test` is green. You should be able to explain why `Contoso.Core` matches an exact id before `Contoso.Cor*`, and why the `.csproj` no longer holds any version.

**Optional challenges**

- **TODO-06:** `TransitivePinningProps` turns on `CentralPackageTransitivePinningEnabled`, so packages that only appear transitively are pinned too.
- **TODO-07:** `Unmapped` lists the ids that no pattern matches. Think about why, once any mapping exists, restore fails with `NU1100` for them.

**Prerequisites:** `PackageReference` and basic MSBuild items and properties, NuGet sources and `nuget.config`, and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The tests only need the .NET 10 SDK, no network. Each method throws `NotImplementedException` with a `TODO-NN` comment explaining the expected text, so the red tests are your checklist.

## Documentation Links

- [Central Package Management, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/consume-packages/central-package-management) (doc)
- [Package Source Mapping, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/consume-packages/package-source-mapping) (doc)
- [Security best practices for NuGet feeds, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/security-best-practices) (doc)
- [nuget.config file reference, packageSourceMapping, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/reference/nuget-config-file) (doc)
- [NU1507 warning reference, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/reference/errors-and-warnings/nu1507) (doc)
