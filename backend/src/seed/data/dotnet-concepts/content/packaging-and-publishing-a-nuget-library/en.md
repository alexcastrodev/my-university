---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I published version 1.0.0 of a library, and renamed `Hello` to `Hi` in version 1.1.0. When creating the package:

```text
error CP0002: Member 'string Contoso.Greeter.Hello(string)' exists on [Baseline]
lib/net10.0/lib.dll but not on lib/net10.0/lib.dll
```

It discovered, on its own, that whoever used `Hello` would break. This is turned on with two lines, and I show them below.

A NuGet package is a zip with your `.dll` and an identification sheet. This lesson shows how to create one, test it on your machine, and publish it.

## Use Cases

- Sharing code between several services of the company.
- Publishing an open source library.
- Avoiding that an update breaks who already uses it.

## Deep Dive

I ran everything on SDKs 10.0.405 and 11.0.101. I did not publish to nuget.org: that part comes from the documentation.

### Creating the package

Everything is in the `.csproj`:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <PackageId>Contoso.Greeter</PackageId>
    <Version>1.0.0</Version>
    <Authors>Contoso</Authors>
    <Description>Greets people.</Description>
    <PackageLicenseExpression>MIT</PackageLicenseExpression>
    <PackageReadmeFile>README.md</PackageReadmeFile>
    <GenerateDocumentationFile>true</GenerateDocumentationFile>
    <IncludeSymbols>true</IncludeSymbols>
    <SymbolPackageFormat>snupkg</SymbolPackageFormat>
  </PropertyGroup>
  <ItemGroup>
    <None Include="README.md" Pack="true" PackagePath="/" />
  </ItemGroup>
</Project>
```

```bash
dotnet pack -o feed
```

Two files are created: the `.nupkg`, with the code, and the `.snupkg`, with the information for debugging.

Watch the `README.md`: it needs the property **and** the `None` line. Without the second, the error is `NU5039`.

In projects that are not packages, such as the tests, use `<IsPackable>false</IsPackable>`.

### Which number to use

| What changed | Example |
|---|---|
| I corrected a flaw | 1.0.0 to 1.0.**1** |
| I added something, without breaking | 1.0.0 to 1.**1**.0 |
| I removed or renamed something | 1.0.0 to **2**.0.0 |
| It is still a test | 2.0.0-**beta.1** |

For test versions in the pipeline, write `VersionPrefix` in place of `Version`:

```bash
dotnet pack --version-suffix rc.1
```

| In the project | Package created |
|---|---|
| `<VersionPrefix>1.2.0</VersionPrefix>` | 1.2.0-rc.1 |
| `<Version>1.0.0</Version>` | 1.0.0: the suffix was **ignored** |

### Discovering what breaks

```xml
<EnablePackageValidation>true</EnablePackageValidation>
<PackageValidationBaselineVersion>1.0.0</PackageValidationBaselineVersion>
```

It compares with the published version, and gives the error from the start of the lesson. If you want to break on purpose, raise the first number and change the version of comparison.

### Test the package, and not the project

A project that compiles can generate an incomplete package. Create another project, which only knows the `feed` folder:

```xml
<configuration>
  <packageSources>
    <clear />
    <add key="local" value="./feed" />
  </packageSources>
</configuration>
```

```bash
dotnet package add Contoso.Greeter
```

Two surprises:

- If you create the same version again, the project will continue with the old one, kept on the machine. Raise the number at each attempt.
- Use, in the test project, the same .NET as your SDK. On SDK 11, a `net10.0` project gave `NU1101`, because it needed a piece of .NET 10 that is on nuget.org. With `net11.0`, it worked.

### Publishing

```bash
dotnet nuget push feed/Contoso.Greeter.1.0.0.nupkg --source https://api.nuget.org/v3/index.json --api-key $KEY
```

- The key should be only for sending, only for your package, and with an expiry date. In GitHub Actions, you do not even need one: see [the pipeline lesson](ci-cd-for-dotnet-github-actions-sbom-sourcelink-and-signing).
- On nuget.org, a published version **does not change and cannot be erased**, only hidden.
- A folder accepts sending the same version twice, without any warning. Do not get used to it.

## Trade-offs

- **A package is a promise**: before creating one, see if a project in the same repository does not solve it.
- **An error in a version is only corrected with another version**: test before publishing.
- **Everything `public` becomes a contract**: leave as `internal` what nobody needs to use.
- **Many test versions pollute the source**: put a rule to erase the old ones, in the private source.

## Lab

In this lab you turn a library into a NuGet package by editing only the project file. You receive the `PackagingFiles` class with methods that throw `NotImplementedException`, and each one must return the text of a `.csproj` (and of a props file). The tests run `dotnet pack`, open the `.nupkg` as a zip and check the `.nuspec` and the file list. The core idea is to see that a package is just a zip with a manifest, and that every decision about metadata, version, `lib/`, `buildTransitive/` or dependencies shows up visibly inside it.

**The scenario**

The problem is packaging a `Contoso.Greeter` library with everything a consumer expects, without leaving the `.csproj`.

- `src/PackagingLab/PackagingFiles.cs`: the methods to implement. `ReadmeMarkdown` and `CoreProject()` (a second library, `Contoso.Core` 2.0.0, used by TODO-05) are already provided.
- `PackagingTests.cs` and `PackSandbox.cs`: write your text into a throwaway folder, run `dotnet pack -c Release -o out` and inspect the zip.

Everything is offline: the projects have no `PackageReference`, nothing is pushed to any feed, and the targets are `net10.0` and `netstandard2.1`, covered by the SDK reference packs. Notice that `PackageId` and `AssemblyName` differ on purpose: one names the package, the other names the DLL inside it.

**What you will do, step by step**

1. **Metadata and version (TODO-00).** In `LibraryProject`, fill in id, authors, description, license, URLs, tags and repository, and build `1.2.3-beta.4` from `VersionPrefix` and `VersionSuffix` (do not use `Version`). The `PackageId` must be `Contoso.Greeter` and the `AssemblyName` `Greeter`.
2. **Readme and symbols (TODO-01).** In `LibraryProjectWithReadmeAndSymbols`, declare the readme twice (the `PackageReadmeFile` property plus a `None` item with `Pack="true"`) and ask for a `.snupkg` with `IncludeSymbols` and `SymbolPackageFormat`.
3. **Do not pack (TODO-02).** In `NotPackableProject`, use `IsPackable` false and confirm that no package comes out.
4. **Multiple frameworks (TODO-03).** In `MultiTargetProject`, use `TargetFrameworks` (plural, semicolon separated) for `net10.0` and `netstandard2.1` and see two folders under `lib/`.
5. **buildTransitive (TODO-04).** Write `BuildTransitiveProps` (a `<Project>` without `Sdk` that sets `GreeterEnabled`) and `ProjectWithBuildTransitive`, which packs the file with `Pack="true"` and a `PackagePath` so it lands at `buildTransitive\Contoso.Greeter.props`.
6. **Dependency, not a bundled DLL (TODO-05).** In `DependentProject`, reference `Contoso.Core` through a `ProjectReference`. In the `.nuspec` it must become a dependency, and `Contoso.Core.dll` must not be copied into `lib/`.

**How you know you are done**

`dotnet test` is green (it takes 20 to 40 seconds, one `dotnet pack` per test). You should be able to explain what is inside your package by looking at `unzip -l out/*.nupkg` and `unzip -p out/*.nupkg '*.nuspec'`.

**Optional challenges**

- **TODO-06:** `ReproducibleProject` turns on `Deterministic`, `ContinuousIntegrationBuild`, `PublishRepositoryUrl` and `EmbedUntrackedSources`.
- **TODO-07:** `PackOnBuildProject` uses `GeneratePackageOnBuild` so a plain `dotnet build` also writes the `.nupkg`.

**Prerequisites:** basic `.csproj` structure (`PropertyGroup`, `ItemGroup`), the concept text on packaging and publishing a NuGet library, and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. Each method starts by throwing `NotImplementedException` with a `TODO-NN` comment saying what the file must contain, so the red tests show what is left. Actually publishing (`dotnet nuget push`) is a manual follow-up and is never part of the tests.

## Documentation Links

- [dotnet pack command](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-pack)
- [NuGet pack and restore as MSBuild targets](https://learn.microsoft.com/en-us/nuget/reference/msbuild-targets)
- [NuGet package versioning](https://learn.microsoft.com/en-us/nuget/concepts/package-versioning)
- [Package validation overview](https://learn.microsoft.com/en-us/dotnet/fundamentals/apicompat/package-validation/overview)
- [Publish NuGet packages](https://learn.microsoft.com/en-us/nuget/nuget-org/publish-a-package)
- [Signing NuGet packages](https://learn.microsoft.com/en-us/nuget/create-packages/sign-a-package)
