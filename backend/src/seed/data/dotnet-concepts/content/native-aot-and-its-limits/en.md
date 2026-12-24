---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Normally, .NET finishes compiling your code **while it runs**. With Native AOT, everything is compiled before, and the result is a common executable, as in C or Go. I measured a small API, in the two ways:

| | Normal | Native AOT |
|---|---|---|
| First response after opening | 244 ms | **43 ms** |
| Memory after 200 requests | 79 MB | **29 MB** |
| Time to publish | **3 s** | 25 s |

In exchange, nothing can be created or discovered while running. This lesson shows what stops working, and when it is worth it.

## Use Cases

- Functions in the cloud that turn on and off all the time.
- Command line tools.
- Many small services on the same machine.

## Deep Dive

I measured on Linux arm64, with .NET 10.0.16. On .NET 11, the same API was also faster with AOT (84 against 231 ms), but used more memory in both: 74 and 123 MB. Measure yours.

### Turning it on

```xml
<PublishAot>true</PublishAot>
```

```bash
dotnet publish -r linux-x64
```

You need a C compiler on the machine that publishes. Without it, the error is `Platform linker ('clang' or 'gcc') not found`. On Linux: `apt install clang zlib1g-dev`.

And publish **on the same system** where it will run. From Windows you do not generate a Linux one: use a container.

### What stops working

I ran the same code in both:

| Code | Normal | Native AOT |
|---|---|---|
| Creating code when running (`Reflection.Emit`) | Works | `PlatformNotSupportedException` |
| `dynamic` | Works | `ArgumentNullException`, a confusing error |
| `List<T>` of a `struct` chosen when running | Works | `NotSupportedException` |
| Loading a `.dll` when running | Works | Does not work |
| `expression.Compile()` | 21 ms | Works, **20 times slower**: 443 ms |

For almost everything, the compiler warns before, with `IL3050` and `IL2026`. Each warning is a possible error in production. Make them stop the build:

```xml
<TreatWarningsAsErrors>true</TreatWarningsAsErrors>
```

The last row does not give an error or a warning when running. Libraries that depend on it only become slow.

### The error without a warning

In an API, the JSON needs a list of the types that it will use:

```csharp
[JsonSerializable(typeof(Todo[]))]
partial class AppJson : JsonSerializerContext;

builder.Services.ConfigureHttpJsonOptions(o =>
    o.SerializerOptions.TypeInfoResolverChain.Insert(0, AppJson.Default));
```

I took out the last line. It published **without any warning**, opened, and the first request gave 500:

```text
NotSupportedException: JsonTypeInfo metadata for type 'Todo[]' was not provided
```

So, test the published program, calling all the routes.

### What works in ASP.NET Core?

| Works | Does not work |
|---|---|
| Minimal APIs, gRPC | Controllers (MVC) |
| JWT, CORS, health checks | Blazor Server |
| Cache, rate limiting | Sessions |

**EF Core** is still experimental with AOT, including version 11, and Microsoft does not recommend it in production. Use SQL directly, or a library that generates code when compiling.

Start with the ready template: `dotnet new webapiaot`.

## Trade-offs

- **Opening fast only matters if it opens many times**: for a server that stays on for weeks, 200 ms do not change anything.
- **The normal one learns while it runs**, and optimizes what is used most. AOT does not. In code that runs for hours, measure both.
- **Fewer libraries**: check the ones that you use before starting, and not at the end.
- **Keep the debug file** (`.dbg` or `.pdb`) of each version. Without it, an error report has no names.

## Lab

In this lab you see what Native AOT demands of your code without ever running the native compiler. You receive the structure ready and `Snippets.cs` with code snippets already written, some deliberately hostile to AOT. In `AotFiles`, the methods throw `NotImplementedException` and return text: project files and small C# files. The core idea is to predict which warning (`IL2026` or `IL3050`) each risky snippet raises, replace the risky code with AOT-safe code, and realize that the analyzer is the day-to-day tool, while the real publish stays as a manual follow-up.

**The scenario**

The problem is finding out, at build time, what would break in a native binary.

- `AotFiles.cs`: the methods to implement (projects and C# snippets).
- `Snippets.cs` (given): `MakeGenericType`, `LoadFrom`, `JsonReflection` (AOT-hostile), `SlowFactory` (annotated with `[RequiresDynamicCode]`) and `Clean` (no problem).
- `AotTests.cs` and `AotSandbox.cs`: write your text into a throwaway folder and use the .NET CLI in two ways: `dotnet msbuild -getProperty` to evaluate a project and `dotnet build` of a library with the analyzers on, reading the warnings.

The tests refuse to build any project that sets `PublishAot`, because a native publish would download ILCompiler and need a native toolchain.

**What you will do, step by step**

1. **Project with PublishAot (TODO-00).** In `PublishAotProject`, write a `net10.0` console project with `OutputType` `Exe` and `PublishAot` true. The tests only evaluate it: the three analyzers and `PublishTrimmed` must follow from it, and `InvariantGlobalization` must not.
2. **Compatible library (TODO-01).** In `AotCompatibleLibrary`, use `IsAotCompatible` instead of `PublishAot`: analyzers on, nothing published.
3. **Predict the warnings (TODO-02).** In `WarningIdsForMakeGenericType`, `WarningIdsForLoadFrom` and `WarningIdsForJsonReflection`, return the ids you expect. The test builds the three snippets and compares with the real output.
4. **Safe JSON (TODO-03).** In `JsonSourceGeneratedSnippet`, write a `record Todo`, a `TodoJsonContext` with `[JsonSerializable]` and a `TodoJson` with `ToJson` and `FromJson` using `TodoJsonContext.Default.Todo`. No warnings, and the compiled library must round-trip.
5. **Generics the compiler can see (TODO-04).** In `GenericFactorySnippet`, replace `MakeGenericType` and `Array.CreateInstance` with `List<T> Create<T>()` and `T[] NewArray<T>(int)`.
6. **Be honest about dynamic code (TODO-05).** In `DynamicCodeWrapperSnippet`, keep `MakeGenericType` inside a method marked `[RequiresDynamicCode]`. The warning disappears from the body and shows up on the caller that does not repeat the annotation.

**How you know you are done**

`dotnet test` is green (about 15 to 30 seconds, no network). You should be able to explain why the warning "moves" to the callers in TODO-05 and why a clean analyzer does not guarantee that the published binary works (a forgotten JSON context registration passes with no warning).

**Optional challenges**

- **TODO-06:** `StrictAotLibrary` turns `IL2026` and `IL3050` into errors with `WarningsAsErrors`.
- **TODO-07:** `GuardedFactorySnippet` calls a `[RequiresDynamicCode]` method only inside `if (RuntimeFeature.IsDynamicCodeSupported)`, a guard the analyzer understands.

**Prerequisites:** the concept text on Native AOT, basic `.csproj` structure and what a NuGet-free class library looks like, and the .NET 10 SDK (10.0.100).

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The methods in `src/NativeAotLab/AotFiles.cs` start by throwing `NotImplementedException` with a `TODO-NN` comment, so the red tests are your checklist. To see the analyzers on your own code, use `dotnet build -p:IsAotCompatible=true`.

## Documentation Links

- [Native AOT deployment overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/) (doc)
- [Introduction to AOT warnings, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/fixing-warnings) (doc)
- [Native AOT cross-compilation, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/cross-compile) (doc)
- [ASP.NET Core support for Native AOT, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/native-aot) (doc)
- [NativeAOT Support and Precompiled Queries (Experimental), EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/nativeaot-and-precompiled-queries) (doc)
- [System.Text.Json source generation, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/source-generation) (doc)
