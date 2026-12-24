---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

`dotnet publish` can deliver your program in several ways. I published the same small one, which only prints a JSON, in seven:

| How | Files | Size | Opens and closes in |
|---|---|---|---|
| Default (needs .NET on the machine) | 5 | 0.8 MB | 71 ms |
| Default + ReadyToRun | 5 | 2.1 MB | 65 ms |
| With .NET included | 192 | 87 MB | 65 ms |
| ... in only one file | **1** | 80 MB | 68 ms |
| ... compressed | 1 | 37 MB | **168 ms** |
| ... trimmed | 1 | **20 MB** | 119 ms |
| ... trimmed + ReadyToRun | 1 | 46 MB | **39 ms** |

The smallest one is not the fastest. This lesson shows what each option does, and which one to choose.

## Use Cases

- Delivering a tool to somebody who does not have .NET installed.
- Making a container image smaller.
- Making a program open faster.

## Deep Dive

I measured on Linux arm64, SDK 10.0.405, with the median of 15 runs. SDK 11.0.101 gave the same order.

### Which one to choose?

| Your case | Use |
|---|---|
| A server or a container with .NET | The default |
| A tool for the machine of others | One file, with .NET included |
| Opening fast matters a lot | Trimmed + ReadyToRun, or [Native AOT](native-aot-and-its-limits) |

### With or without .NET included

```bash
dotnet publish                                # needs .NET installed
dotnet publish -r linux-x64 --self-contained  # takes .NET with it
```

The second one works on a machine without .NET, but only on that system: `linux-x64`, `win-x64`, `osx-arm64`.

And there is an important detail about **security**. When a correction for .NET comes out, whoever uses the installed one updates the machine and that is it. If .NET is included in your program, **you** need to publish again.

### Only one file

```bash
dotnet publish -r linux-x64 --self-contained -p:PublishSingleFile=true
```

Careful with code that looks for its own folder:

```csharp
typeof(Program).Assembly.Location   // "" in a single file
AppContext.BaseDirectory            // works always
```

The compiler warns with `IL3000`. Libraries in C or C++, such as the one of SQLite, stay **outside** the file.

### Trimming what is not used

`-p:PublishTrimmed=true` removes the parts of .NET that your program does not call. To discover this, it reads the code. If you choose a class by **text**, it does not see it:

```csharp
var type = Type.GetType(args[0]);              // the name only arrives when running
JsonSerializer.Serialize(new Invoice(10m));    // looks for the properties when running
```

| | Normal | Trimmed |
|---|---|---|
| `Type.GetType("Other")` | Finds it | **`null`** |
| `JsonSerializer.Serialize(...)` | `{"Total":10}` | **`InvalidOperationException`** |

The good news: it had warned about both when publishing, with `IL2057` and `IL2026`. So, make these warnings become errors:

```xml
<PublishTrimmed>true</PublishTrimmed>
<TreatWarningsAsErrors>true</TreatWarningsAsErrors>
```

For the JSON, the solution is to [generate the code when compiling](source-generators-and-aot-friendly-code).

### Why did the smaller one start slower?

The libraries of .NET come with code already ready for the processor. Trimming takes this away, and it has to be prepared when opening. `-p:PublishReadyToRun=true` puts it back: it went from 119 to 39 ms, with twice the size.

## Trade-offs

- **The default is the best for servers**: small, and receives the corrections of the machine or of the base image.
- **Compressing exchanges disk for time**: it opened 2.5 times slower. It is good for tools that open rarely.
- **Trimming requires testing the published program**, and not the one in `dotnet run`. The errors only appear in the first.
- **Old libraries may not support trimming**: if the warning `IL2104` appears, it comes from a package, and not from your code.

## Lab

In this lab you describe the publish switches in MSBuild (framework-dependent, self-contained with a `RuntimeIdentifier`, single file, trimming, feature switches, ReadyToRun) and watch the trim and single-file analyzers point at the code that would break in a published app, then fix that code. You receive the structure ready, with `ProjectFiles` and `AnalyzerFiles` throwing `NotImplementedException`, and your job is to return the text of `.csproj` files and of a small C# program. The core idea is to feel that publishing is a project decision that the SDK partly infers (for example, `PublishSingleFile` turns the analyzer on by itself), and that reflection-heavy code only shows its problem after publishing.

**The scenario**

The problem is publishing a lean executable without breaking what depends on reflection.

- `ProjectFiles.cs`: methods that return `.csproj` text (`FrameworkDependentProject`, `SelfContainedSingleFileProject`, `TrimmedProject`, `SlimRuntimeProject`).
- `AnalyzerFiles.cs`: `AnalyzerProject` (a project with the analyzers on) and `FixedProgram` (the corrected version of the program).
- `SampleCode.cs`: `RiskyProgram`, already provided, with four classic problems: a type chosen from a string (IL2057), reflection over an unannotated `Type` (IL2070), reflection-based JSON (IL2026) and `Assembly.Location` (IL3000).

This lab does not run `dotnet publish`: that would download runtime packs of tens of MB. The tests evaluate the project with `dotnet msbuild -getProperty` and run `dotnet build` on a framework-dependent project, where the analyzers already emit the same `IL` warnings. Everything is offline.

**What you will do, step by step**

1. **Framework-dependent (TODO-00).** In `FrameworkDependentProject`, write a `net10.0` console project with no RID and with `SelfContained` and `UseAppHost` false. The test passes a RID only on the command line to prove it does not imply self-contained.
2. **Self-contained and single file (TODO-01).** In `SelfContainedSingleFileProject`, set the RID, `SelfContained`, `PublishSingleFile` and `IncludeNativeLibrariesForSelfExtract`. Do not write the analyzer property: `PublishSingleFile` already turns `EnableSingleFileAnalyzer` on.
3. **Trimming (TODO-02).** In `TrimmedProject`, turn on `PublishTrimmed`, set `TrimMode` and create one `TrimmerRootAssembly` per assembly that ILLink must never cut.
4. **Slim runtime (TODO-03).** In `SlimRuntimeProject`, turn off what the app does not use (`InvariantGlobalization`, `EventSourceSupport`, `UseSystemResourceKeys`), opt back in to `Http3Support` (trimming turns it off in .NET 10) and set `TrimmerSingleWarn` to false to see every warning.
5. **See the warnings (TODO-04).** In `AnalyzerProject`, turn on the trim and single-file analyzers (through `PublishTrimmed` and `PublishSingleFile` or directly) so that building `RiskyProgram` emits IL2026, IL2057, IL2070 and IL3000.
6. **Fix the code (TODO-05).** In `FixedProgram`, replace `Type.GetType` with `typeof(Plugin)`, annotate the parameter with `[DynamicallyAccessedMembers]`, use a source-generated `JsonSerializerContext` and replace `Assembly.Location` with `AppContext.BaseDirectory`. The program must print the same four lines with no IL warning. This step depends on TODO-04.

**How you know you are done**

`dotnet test` is green (it takes about 4 to 10 seconds). You should be able to explain which warning comes from which line of `RiskyProgram` and why the fixed version keeps working after trimming.

**Optional challenges**

- **TODO-06:** `ReadyToRunCompressedProject` combines `PublishReadyToRun` and `EnableCompressionInSingleFile`.
- **TODO-07:** `StrictAnalyzerProject` puts IL2026, IL2057 and IL2070 in `WarningsAsErrors`, so the build fails instead of warning.

**Prerequisites:** the concept text on self-contained, single-file and trimmed publishing, basic `.csproj` structure (`PropertyGroup`, `ItemGroup`) and the .NET 10 SDK (10.0.100).

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. Until you implement a TODO, its test fails with `NotImplementedException`. Afterwards, as a manual follow-up (it needs network the first time), run `dotnet publish -c Release -r linux-x64 --self-contained -p:PublishSingleFile=true -p:PublishTrimmed=true` on a console project and compare the output sizes.

## Documentation Links

- [.NET application publishing overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/) (doc)
- [Create a single file for application deployment, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/single-file/overview) (doc)
- [Trim self-contained applications, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/trimming/trim-self-contained) (doc)
- [Trimming options, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/trimming/trimming-options) (doc)
- [Fixing trim warnings, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/trimming/fixing-warnings) (doc)
- [ReadyToRun deployment overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/ready-to-run) (doc)
- [HTTP/3 disabled by default with PublishTrimmed (.NET 10 breaking change), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/compatibility/networking/10.0/http3-disabled-with-publishtrimmed) (doc)
- [.NET RID catalog, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/rid-catalog) (doc)
