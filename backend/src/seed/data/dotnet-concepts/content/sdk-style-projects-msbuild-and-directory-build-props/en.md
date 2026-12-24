---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

This is a complete project:

```xml
<Project Sdk="Microsoft.NET.Sdk" />
```

Even so, it compiles all your files and knows which version of .NET to use. I asked **MSBuild**, the program that assembles the build, to show everything that this line brings: 17,836 lines came out.

The version of .NET, in this case, came from a second file, which is valid for all the projects of the folder:

```xml
<Project>
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
</Project>
```

It is called `Directory.Build.props`. This lesson shows how to use it, how to ask MSBuild where a value came from, and two traps.

## Use Cases

- Having the same rules in all the projects, without copying.
- Discovering why a setting has no effect.
- Discovering why a file is, or is not, compiled.

## Deep Dive

I ran everything with SDK 10.0.100.

### Every `.cs` in the folder is compiled

You do not list the files. All those in the folder and in the subfolders enter, except `bin` and `obj`. If a forgotten file breaks the build, remove it from the list:

```xml
<ItemGroup>
  <Compile Remove="old/**" />
</ItemGroup>
```

### Ask, do not guess

```bash
dotnet msbuild App.csproj -getProperty:TargetFramework -getProperty:Nullable
dotnet msbuild App.csproj -getItem:Compile
dotnet msbuild App.csproj -pp:everything.xml
```

The first two give the final value and the list of files, without compiling. The third writes everything in a file, with the place each line came from.

### Trap 1: only the nearest file counts

I put a second `Directory.Build.props` in the `tests` folder. It did not add to the one above: it **replaced** it. The tests ended up without rules:

```text
TargetFramework: ""     Nullable: ""     TreatWarningsAsErrors: false
```

To keep both, bring in the one above:

```xml
<Project>
  <Import Project="$([MSBuild]::GetPathOfFileAbove('Directory.Build.props', '$(MSBuildThisFileDirectory)../'))" />
  <PropertyGroup><IsTestProject>true</IsTestProject></PropertyGroup>
</Project>
```

### Trap 2: the order

| File | It is read |
|---|---|
| `Directory.Build.props` | **Before** your project |
| `App.csproj` | In the middle |
| `Directory.Build.targets` | **After** your project |

I put the same condition in both files, "if this project is an executable":

| Where | Worked? |
|---|---|
| In `.props` | No: the project had not been read yet |
| In `.targets` | Yes |

The rule: **default values in `.props`, and whatever depends on the project in `.targets`**.

When the same value appears in several places, the last one wins. And the command line (`-p:Name=value`) beats all of them.

### The other pieces

- **`.slnx`**: the new solution format, shorter and easy to read. `dotnet new sln` still created a `.sln` in SDK 10.0.100, and already creates a `.slnx` in 10.0.405 and in 11.
- **`Directory.Packages.props`**: the same idea, for the [versions of the packages](central-package-management-and-package-source-mapping).
- **`-bl`**: `dotnet build -bl` records everything the build did, to open in the MSBuild Structured Log Viewer.

## Trade-offs

- **What is invisible surprises**: whoever opens the `.csproj` does not see that the rules come from another folder. Keep a single file at the root.
- **`TreatWarningsAsErrors` keeps the code clean, and breaks the build when updating**: a new SDK can bring new warnings.
- **Copying a project into your folder changes it**: it starts to follow your rules.

## Lab

In this lab you write the MSBuild files that make a modern project work. You receive the `MsBuildFiles` class with methods that throw `NotImplementedException`, and each one must return the text of an MSBuild file. The tests write your text into a throwaway folder tree and ask `dotnet msbuild` what it really evaluated. The core idea is to watch MSBuild confirm (or contradict) what you wrote, and to understand the order: `Directory.Build.props` runs before the project body, `Directory.Build.targets` runs after it.

**The scenario**

The problem is configuring several projects without repeating properties in every `.csproj`.

- `src/SdkStyleLab/MsBuildFiles.cs`: the methods to implement (`ClassLibraryProject`, `ProjectWithExcludedFile`, `DirectoryBuildProps`, `ProjectOverridingNullable`, `DirectoryBuildTargets`, `NestedDirectoryBuildProps`, `CustomTargetProject`).
- `MsBuildSandbox.cs`: creates the temporary tree and runs `dotnet msbuild -getProperty:... -getItem:Compile`.
- `MsBuildTests.cs`: one test per TODO.

Nothing is restored or compiled, and there is no network. The tests only fail when MSBuild really evaluates something different from what the TODO asks.

**What you will do, step by step**

1. **Minimal SDK project (TODO-00).** In `ClassLibraryProject`, return `<Project Sdk="Microsoft.NET.Sdk">` with a `PropertyGroup` holding only `TargetFramework` `net10.0`. The SDK handles the rest, including the implicit `Compile` glob.
2. **Exclude from the glob (TODO-01).** In `ProjectWithExcludedFile`, add an `ItemGroup` with `Compile Remove="Legacy/**"` to drop the `Legacy` folder.
3. **Shared props (TODO-02).** In `DirectoryBuildProps` (root `<Project>` without `Sdk`), set `TargetFramework`, `Nullable`, `LangVersion` 14.0 and `TreatWarningsAsErrors`. In `ProjectOverridingNullable`, override `Nullable` to `disable` in the body: the body runs after the props file, so it wins.
4. **Targets sees the project (TODO-03).** In `DirectoryBuildTargets`, set `ProjectKind` to `library` by default and `app` when `OutputType` is `Exe`. This only works because `.targets` is imported after the project body.
5. **Chain the files (TODO-04).** In `NestedDirectoryBuildProps`, import the parent with `GetPathOfFileAbove` and only then set `IsTestProject` to `true`. Without the import, the root file is hidden.
6. **Custom target (TODO-05).** In `CustomTargetProject`, create the target `WriteStamp` that uses `WriteLinesToFile` (with `Overwrite="true"`) to write `$(AssemblyName)|$(TargetFramework)` to `stamp.txt` inside `$(MSBuildProjectDirectory)`.

**How you know you are done**

`dotnet test` is green. You should be able to explain why the project's `Nullable` beats the props file, why the `.targets` file can read `OutputType`, and run `dotnet msbuild MyProject.csproj -getProperty:Nullable -getItem:Compile` on a project of your own to see what the tests see.

**Optional challenges**

- **TODO-06:** `ReleaseStrictProject` turns on `TreatWarningsAsErrors` only when `Configuration` is `Release`.
- **TODO-07:** `ExplicitCompileProject` turns off the default compile items and lists `Program.cs` by hand.

**Prerequisites:** basic `.csproj` structure (`PropertyGroup`, `ItemGroup`), the concept text on SDK-style projects and `Directory.Build.props`, and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. Each method starts by throwing `NotImplementedException` with a `TODO-NN` comment saying what the file must contain, so the red tests show what is left.

## Documentation Links

- [Customize your build, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/customize-your-build) (doc)
- [.NET project SDKs, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/project-sdk/overview) (doc)
- [MSBuild properties for .NET SDK projects, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/project-sdk/msbuild-props) (doc)
- [Artifacts output layout, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/sdk/artifacts-output) (doc)
- [dotnet new sln and the default templates, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-new-sdk-templates) (doc)
- [MSBuild binary log, MSBuild wiki](https://github.com/dotnet/msbuild/blob/main/documentation/wiki/Binary-Log.md) (doc)
