---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A plugin is code the application finds and loads while running, without having been compiled with it. In .NET, each plugin lives in an `AssemblyLoadContext`: a separate space of names, in which it can have its own version of a library. If the context is **collectible**, it can also be unloaded.

The idea of loading contexts with separate names, and the problems of type identity that come with it, was described by Liang and Bracha in 1998 for Java's class loaders. The lesson is the same here: two types with the same name, loaded by different contexts, are **different types**.

This concept builds a small host with two plugins and shows the three classic errors. The outputs come from .NET 11.

## Use Cases

- **An application extended by others**: an editor, an ERP, a build tool.
- **Two parts that need incompatible versions** of the same library.
- **Updating an extension** without restarting the process.
- **Running code compiled on the spot** and freeing the memory afterwards.

## Deep Dive

### The contract

A small assembly, shared by the host and by the plugins:

```csharp
namespace Contract;

public interface IPlugin
{
    string Run();
}
```

In the plugin's project, two settings matter:

```xml
<PropertyGroup>
  <EnableDynamicLoading>true</EnableDynamicLoading>
</PropertyGroup>
<ItemGroup>
  <ProjectReference Include="../Contract/Contract.csproj">
    <Private>false</Private>
    <ExcludeAssets>runtime</ExcludeAssets>
  </ProjectReference>
</ItemGroup>
```

`EnableDynamicLoading` copies the dependencies to the output folder. `Private=false` leaves the contract out, because the host already has it.

### The context

```csharp
sealed class PluginContext(string pluginPath)
    : AssemblyLoadContext(Path.GetFileNameWithoutExtension(pluginPath), isCollectible: true)
{
    private readonly AssemblyDependencyResolver _resolver = new(pluginPath);

    protected override Assembly? Load(AssemblyName name)
    {
        if (name.Name == "Contract") return null;   // use the host's

        var path = _resolver.ResolveAssemblyToPath(name);
        return path is null ? null : LoadFromAssemblyPath(path);
    }
}
```

Returning `null` means "ask the default context". `AssemblyDependencyResolver` reads the plugin's `.deps.json` and finds its libraries.

```csharp
var context = new PluginContext(path);
var assembly = context.LoadFromAssemblyPath(path);
var type = assembly.GetTypes().First(t => typeof(IPlugin).IsAssignableFrom(t) && !t.IsAbstract);
var plugin = (IPlugin)Activator.CreateInstance(type)!;
```

Two plugins, each with its own version of the same library, in the same process:

```
A uses Json 12.0.0.0 {"x":1}
B uses Json 13.0.0.0 {"x":1}
```

### Error 1: the contract loaded twice

If the context also loads its own copy of `Contract.dll`:

```
InvalidCastException: Unable to cast object of type 'PluginA.P' to type 'Contract.IPlugin'.
```

The message seems absurd, because `P` implements `IPlugin`. But it implements the `IPlugin` of **its** context, and the host asks for the one of the default context. The identity of a type is the name plus the context that loaded it. Everything that crosses the border has to come from a single place: the contract, and also the types that appear in its signatures.

### Error 2: `Unload` that does not unload

`Unload()` only starts the process. The memory goes away when no one refers to the context any more:

```csharp
[MethodImpl(MethodImplOptions.NoInlining)]
static WeakReference RunOnce(string path)
{
    var context = new PluginContext(path);
    // load, use...
    context.Unload();
    return new WeakReference(context);
}

var weak = RunOnce(path);
for (var i = 0; weak.IsAlive && i < 10; i++)
{
    GC.Collect();
    GC.WaitForPendingFinalizers();
}
```

| Situation | Unloaded? |
|---|---|
| nothing kept | yes, after 3 collections |
| one plugin object in a `static` field | **no** |
| after releasing this object | yes |

A single reference holds everything: an event subscribed and not removed, a cache keyed by `Type`, a thread still running, a timer. There is no error message. `NoInlining` avoids that a local variable of the calling method holds the context.

The `WeakReference` is the test to have in your suite: load, use, unload, and check that it died.

### Error 3: treating it as security

The plugin runs in the same process, with the same permissions. It saw the host's assemblies through `AppDomain.CurrentDomain.GetAssemblies()`, and can read files, environment variables and memory. An `AssemblyLoadContext` isolates **versions**, and not **trust**.

For code from someone you do not trust, use another process, a container or WebAssembly, and communicate by messages.

## Trade-offs

- **Plugin or configuration.** If all the variations are yours and go out in the same deploy, an interface and dependency injection solve it without any of this.
- **The contract is a public API.** Adding a method to `IPlugin` breaks the plugins already compiled. Use a new interface or a default implementation, and keep the contract small.
- **It does not work with Native AOT**, which has no compiler at runtime to load IL, and trimming removes what the plugin might use.
- **Unloading is optional.** If restarting the process is acceptable, use a context that is not collectible. It removes the most difficult part and some limitations.

## Documentation Links

- [Dynamic Class Loading in the Java Virtual Machine, Liang and Bracha, OOPSLA 1998](https://doi.org/10.1145/286936.286945) (paper)
- [Create a .NET application with plugins, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tutorials/creating-app-with-plugin-support) (doc)
- [Understanding AssemblyLoadContext, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/dependency-loading/understanding-assemblyloadcontext) (doc)
- [How to use and debug assembly unloadability, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/assembly/unloadability) (doc)
