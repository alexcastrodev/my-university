---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

I copied `LibB.dll` into the folder of the application and ran it:

```text
FileNotFoundException: Could not load file or assembly 'LibB, Version=1.0.0.0'.
The system cannot find the file specified.
```

But the file **was there**. I deleted another file, `App.deps.json`, and the program worked.

.NET does not look for libraries in the folder: it follows a **list**. This lesson shows the files that are born with your program, what each one does, and how to solve this type of error.

## Use Cases

- Solving `Could not load file or assembly`.
- Solving `You must install .NET to run this application`.
- Loading plugins, each one with its own versions.

## Deep Dive

I ran everything with .NET 10 on Linux.

### What there is in the folder

| File | What it is |
|---|---|
| `App.dll` | Your code. It is called an **assembly** |
| `App` or `App.exe` | A small program that only starts `App.dll` |
| `App.deps.json` | The **list** of the libraries that it uses |
| `App.runtimeconfig.json` | Which .NET it needs |

### How it starts

1. It reads `runtimeconfig.json`: "I need .NET 10.0.0".
2. It looks for an installed one. In my case, it chose 10.0.16, because fixes of the same version are accepted.
3. It reads `deps.json`, and assembles the list of what can be loaded.
4. Only then does it run your code.

To see each step, on the screen:

```bash
DOTNET_HOST_TRACE=1 dotnet App.dll
```

### If the library is not found

| Situation | What to do |
|---|---|
| The `.dll` is not in the folder | The publish was incomplete. Publish again |
| The `.dll` is there, but not in `deps.json` | Do not copy files by hand. Add a reference to the project and publish |
| Another version is there | See which package asked for it, with `dotnet nuget why` |

And if the message is `You must install .NET`, the runtime is missing, or the `DOTNET_ROOT` variable points to the wrong folder.

### Two versions of the same library

Normally, the program can have only one. When loading the second:

```text
FileLoadException: ... Assembly with same name is already loaded
```

For plugins, there is `AssemblyLoadContext`: a separate space for each one.

```csharp
class PluginContext(string folder) : AssemblyLoadContext(isCollectible: true)
{
    protected override Assembly? Load(AssemblyName name)
    {
        var path = Path.Combine(folder, name.Name + ".dll");
        return File.Exists(path) ? LoadFromAssemblyPath(path) : null;
    }
}
```

With two spaces, both versions lived together: `tax v1 and tax v2`. And I managed to remove one from memory with `Unload()`, without restarting.

Careful: the class `Tax` of one space is **not** the same type as the class `Tax` of the other. To talk to the plugins, use an interface that lives in the main program. See [plugins](plugins-with-collectible-assemblyloadcontext).

### Moving a class to another library

Whoever has already compiled against `LibA` continues to look for it there. Leave a notice in the old one:

```csharp
[assembly: TypeForwardedTo(typeof(Shapes.Greeter))]
```

I exchanged the two libraries without recompiling the application, and it found the class in the new place.

## Trade-offs

- **The list avoids surprises, and prevents improvising**: a forgotten file in the folder does not enter by accident.
- **Using the installed .NET** makes the folder small, and depends on the machine. The alternative is to [send everything together](self-contained-single-file-and-trimmed-publishing).
- **Plugins in separate spaces use more memory**: each one loads its copy.
- **`Unload` only works if nobody still uses anything from there**: one forgotten reference is enough for it to stay, without any warning.

## Documentation Links

- [Default probing, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/dependency-loading/default-probing) (doc)
- [Understanding System.Runtime.Loader.AssemblyLoadContext, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/dependency-loading/understanding-assemblyloadcontext) (doc)
- [Managed assembly loading algorithm, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/dependency-loading/loading-managed) (doc)
- [Type forwarding in the common language runtime, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/assembly/type-forwarding) (doc)
- [Reference assemblies, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/assembly/reference-assemblies) (doc)
- [Troubleshoot app launch failures, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/runtime-discovery/troubleshoot-app-launch) (doc)
- [Reference assemblies in Roslyn (refout), dotnet/roslyn](https://github.com/dotnet/roslyn/blob/main/docs/features/refout.md) (doc)
