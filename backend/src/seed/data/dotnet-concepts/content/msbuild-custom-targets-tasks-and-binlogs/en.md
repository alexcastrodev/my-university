---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

You can put your own steps in `dotnet build`: generate a file, join resources, call another tool. Each step is a **target**. Mine joined text files, and took 2 seconds:

| Build | Did the step run? | Total time |
|---|---|---|
| First | Yes | 2.4 s |
| Second, without changing anything | **No** | 0.36 s |
| After changing a file | Yes | 2.4 s |
| After **deleting** a file | **No** | 0.37 s |

The second row is what we want. The last one is a trap: the result still had the content of the deleted file.

## Use Cases

- Generating code before compiling.
- Taking away a slow step that repeats for nothing.
- Discovering why the build takes so long.

## Deep Dive

I ran everything on SDKs 10.0.405 and 11.0.101.

### A step that generates code

Put it in `Directory.Build.targets`, and it is valid for all the projects:

```xml
<Project>
  <Target Name="GenerateBuildInfo" BeforeTargets="CoreCompile"
          Inputs="$(MSBuildProjectFile)" Outputs="$(IntermediateOutputPath)BuildInfo.g.cs">
    <WriteLinesToFile File="$(IntermediateOutputPath)BuildInfo.g.cs" Overwrite="true"
                      Lines="internal static class BuildInfo { public const string Project = &quot;$(MSBuildProjectName)&quot;%3B }" />
    <ItemGroup>
      <Compile Include="$(IntermediateOutputPath)BuildInfo.g.cs" />
      <FileWrites Include="$(IntermediateOutputPath)BuildInfo.g.cs" />
    </ItemGroup>
  </Target>
</Project>
```

Now the code can use `BuildInfo.Project`. Piece by piece:

| Piece | What it does |
|---|---|
| `BeforeTargets="CoreCompile"` | Runs before the compiler |
| `Inputs` and `Outputs` | Skips it, if the result is newer than the inputs |
| `<Compile Include>` | Puts the new file in the compilation |
| `<FileWrites>` | `dotnet clean` erases it too |
| `%3B` | It is the `;`, which has another meaning here |

### The trap of the deleted file

MSBuild compares **dates**. When you delete a file, the others continue old, and it thinks that nothing changed. If this matters, do not use `Inputs` in that step, or run `dotnet clean`.

And if you give `Inputs` without `Outputs`, it is an error. A step without either of the two runs always.

### Do not use the name of a step that already exists

I created a target called `PrepareForPublish`, which .NET already has. Mine was **ignored without any warning**. When connecting to it, it worked:

```xml
<Target Name="ShopAfterPublish" AfterTargets="PrepareForPublish">
  <Message Importance="high" Text="ready" />
</Target>
```

Put a prefix of yours in the names.

### Which tool to use inside the step

| Need | Use |
|---|---|
| Writing a file, copying | Ready tasks: `WriteLinesToFile`, `Copy` |
| Calling a program | `<Exec Command="..." />` |
| Logic in C# | A task in a separate project |
| Generating code from your classes | A [source generator](source-generators-and-aot-friendly-code), and not a target |

If you write your own task in C#: in .NET 11, a server keeps MSBuild on between builds, and it may keep using the old version of your task. While you develop it, set `MSBUILDUSESERVER=0`.

### Where did the time go?

```bash
dotnet build -clp:PerformanceSummary      # time of each step, in the terminal
dotnet build -bl                          # records everything in msbuild.binlog
```

The second file opens in the MSBuild Structured Log Viewer. It shows the order, the values and why each step ran or was skipped.

## Trade-offs

- **Each step is one more thing to maintain**: if a script in the pipeline solves it, leave it there.
- **The binlog has everything, even secrets**: it keeps variables and commands. Do not attach it to a public issue without looking.
- **`Exec` depends on the system**: a Linux command does not run on Windows.
- **In `Directory.Build.targets`, it is valid for all the projects**: use `Condition` if only one needs it.

## Documentation Links

- [MSBuild targets, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/msbuild-targets) (doc)
- [Build incrementally, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/incremental-builds) (doc)
- [MSBuild batching, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/msbuild-batching) (doc)
- [MSBuild inline tasks, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/msbuild-inline-tasks) (doc)
- [UsingTask element and task factories, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/usingtask-element-msbuild) (doc)
- [Tutorial: create a custom task, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/tutorial-custom-task-code-generation) (doc)
- [MSBuild binary log, MSBuild wiki](https://github.com/dotnet/msbuild/blob/main/documentation/wiki/Binary-Log.md) (doc)
- [MSBuild Server, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/msbuild-server) (doc)
- [What's new in the SDK and tooling for .NET 11, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/sdk) (doc)
