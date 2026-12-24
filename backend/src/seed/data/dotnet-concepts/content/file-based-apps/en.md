---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Since .NET 10, a single file is enough:

```csharp
Console.WriteLine("hello " + args.Length);
```

```text
$ dotnet run hello.cs -- a b
hello 2
```

There is no `.csproj` and no `Main`. The first time took 2 seconds here, and the next ones 0.15, because the result is kept.

But there is a trap. This other file, just as simple, **breaks when running**:

```csharp
using System.Text.Json;
Console.WriteLine(JsonSerializer.Serialize(new Point(1, 2)));
record Point(int X, int Y);
```

```text
InvalidOperationException: Reflection-based serialization has been disabled
```

This lesson shows how to use it, and how to avoid this.

## Use Cases

- Exchanging a Bash or Python script for C#.
- Trying a package in one minute.
- Making a small command-line tool.

## Deep Dive

I ran everything with SDK 10.0.100, and also in the containers of SDKs 10.0.405 and 11.0.101 when I say so.

### The settings go in the file itself

```csharp
#!/usr/bin/env -S dotnet --
#:property PublishAot=false
#:package Humanizer@2.14.1
using Humanizer;

Console.WriteLine(TimeSpan.FromMinutes(90).Humanize(precision: 2));   // 1 hour, 30 minutes
```

| Line | Used for |
|---|---|
| `#:package Name@Version` | Using a NuGet package |
| `#:property Name=Value` | A setting of the project |
| `#:sdk Microsoft.NET.Sdk.Web` | Making an API |
| `#:project path` | Using another project |
| `#:include other.cs` | Using another file |

They come at the top, before the code.

### The trap: `PublishAot`

These files come ready to become a native program (AOT). This **turns off** the parts of .NET that create code while running. And many libraries need them:

| | By default | With `PublishAot=false` |
|---|---|---|
| Common JSON | Error | `{"X":1,"Y":2}` |
| Dapper | Error | Works |
| EF Core | Error | Works |

So, unless you want a native program, put this as the first line:

```csharp
#:property PublishAot=false
```

The warnings `IL2026` and `IL3050` when compiling are the sign that you need it.

### Running it as a command

On Linux and Mac, with the first line `#!`:

```bash
chmod +x hello.cs
./hello.cs ana
```

### Creating a program without .NET installed

```bash
dotnet publish hello.cs
```

A native program of 1.2 MB came out, in 3 seconds. It starts in about 10 ms, against 150 ms of `dotnet run`. Here the AOT setting must be on.

### More than one file

It depends on the SDK. `#:include greeter.cs` was refused by 10.0.100, and worked in 10.0.405 and in 11.0.101. Update yours before using it.

### When it grows

```bash
dotnet project convert hello.cs
```

It creates a folder with a normal project, and does not erase your file. Do it when you need tests or a solution.

## Trade-offs

- **Keep scripts in their own folder**: if there is a `.csproj` beside it, `dotnet run` runs the project, and not your file.
- **Do not give the file the name of a package**: a `dapper.cs` that uses Dapper did not compile, with `NU1108: Cycle detected`.
- **It inherits settings from the folders above**, such as `Directory.Build.props`. If something strange happens, look there.
- **The other machine needs the SDK**: and not only the runtime. If it does not have it, send the native program.
- **It is not for large systems**: the ideal is one file, with one job.

## Lab

In this lab you learn to write C# programs that live in a single `.cs` file and run with `dotnet run app.cs`, with no project file. You receive the `Apps` class with five methods that throw `NotImplementedException`; each one must return the text of a single-file program. The tests save that text as `app.cs` in a temporary folder and run the real SDK. The core idea is to feel what the SDK does for you (it generates an implicit project) and what it hides by default (for example, that this project targets Native AOT).

**The scenario**

The problem is writing small C# scripts without project ceremony.

- `src/FileBasedAppsLab/Apps.cs`: five methods (`HelloApp`, `AppWithArgs`, `AppWithProperty`, `ShebangApp`, `AppWithCompileError`) that return source code as a string. Raw string literals (`"""`) keep the text readable.
- `FileBasedAppTests.cs`: saves the text as `app.cs`, runs `dotnet run app.cs` as a child process and checks the output and the exit code.

Each test starts the SDK, so it takes a few seconds (the whole suite takes 5 to 60 seconds, and the first run on a machine is the slowest). The lab never uses `#:package`, because that would need NuGet.

**What you will do, step by step**

1. **Hello without a project (TODO-00).** In `HelloApp`, return a program made only of top-level statements that prints exactly `hello from a file-based app`. No `Main`, no `.csproj`.
2. **Arguments and exit code (TODO-01).** In `AppWithArgs`, use the implicit `args` variable: print the arguments joined by `,` and return `args.Length` as the exit code. The test passes the arguments after `--`.
3. **Property directive (TODO-02).** In `AppWithProperty`, start with `#:property PublishAot=false` and print `RuntimeFeature.IsDynamicCodeSupported`. The test expects `True`. Notice that the fourth test runs the same probe without the directive and expects `False`: that is the Native AOT default of the generated project.
4. **Shebang (TODO-03).** In `ShebangApp`, the first line must be `#!/usr/bin/env dotnet`, followed by a program that prints `shebang ok`. The compiler accepts this as a first line (the test is skipped on Windows).
5. **Compile error (TODO-04).** In `AppWithCompileError`, return a program that does not compile (for example, using a name that does not exist). The run must exit with a non-zero code and print a `CSxxxx` error.

**How you know you are done**

`dotnet test` is green. You should be able to explain why the same line prints `False` without the directive and `True` with it, and what the SDK did so the program could run without a project.

**Optional challenges**

- **TODO-05:** the last test runs `dotnet project convert app.cs` on your `AppWithProperty`. Open the generated `app.csproj` and find `PackAsTool`, `UserSecretsId` and `PublishAot`: which did you write, and which did the SDK add?
- **TODO-06:** in a scratch folder, put a class `Greeter` in `greeter.cs` and use it from `app.cs`. On SDK 10.0.100 the build fails with `CS0103`, because the app is exactly one file. Check whether your SDK supports `#:include` before relying on it.

**Prerequisites:** C# top-level statements and raw string literals, and the .NET 10 SDK (10.0.100 or later) on your `PATH`.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. Each method starts by throwing `NotImplementedException` with a `TODO-NN` comment explaining the expected program, so the red tests are your checklist.

## Documentation Links

- [File-based apps, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/sdk/file-based-apps) (doc)
- [What's new in the SDK and tooling for .NET 10, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-10/sdk) (doc)
- [dotnet run command, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-run) (doc)
- [Native AOT deployment overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/) (doc)
- [Compilation config settings (dynamic code), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/runtime-config/compilation) (doc)
