---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

A library can be compiled several times, one for each version of .NET, and go in a single package. I installed the same package in two applications:

| Application | What it printed |
|---|---|
| .NET 10 | `net10 path: True` |
| .NET 8 | `fallback path: True` |

Each one received a different `.dll`. This is called **multi-targeting**.

It is only useful to whoever makes **libraries**. If your project is an application, choose one version and be happy.

## Use Cases

- A library used by old systems, in .NET Framework 4.8.
- Taking advantage of what is new, without abandoning who has not updated yet.

## Deep Dive

### Compiling for two versions

Note the **s** in `TargetFrameworks`:

```xml
<TargetFrameworks>netstandard2.0;net10.0</TargetFrameworks>
```

The package comes with two folders, `lib/netstandard2.0` and `lib/net10.0`. NuGet delivers the closest one that works. As there is no folder for .NET 8, it received the oldest, `netstandard2.0`.

### Different code for each one

```csharp
public static string Describe(string text)
{
#if NET10_0_OR_GREATER
    return $"net10 path: {text.Contains('x')}";
#else
    return $"fallback path: {text.IndexOf('x') >= 0}";
#endif
}
```

Prefer `NET10_0_OR_GREATER`, and not `NET10_0`: this way it continues valid when you add .NET 11.

### What to choose?

| Your library is for | Use |
|---|---|
| Your own applications | Only `net10.0` |
| Anybody in current .NET | The oldest one still [supported](dotnet-support-lifecycle-and-choosing-a-target) |
| Also .NET Framework | `netstandard2.0;net10.0` |

`netstandard2.0` is a list of things that exist in **all** the versions, including .NET Framework. It works everywhere, and in exchange has fewer things. It does not receive news anymore. And skip `netstandard2.1`: .NET Framework does not support it.

### New C# in old .NET

In `netstandard2.0`, the default language is C# 7.3, from 2018. I tried to use `init`:

```text
error CS8370: Feature 'init-only setters' is not available in C# 7.3.
```

I set `<LangVersion>13.0</LangVersion>`, and the error became another:

```text
error CS0518: Predefined type 'System.Runtime.CompilerServices.IsExternalInit' is not defined
```

In other words, some features need only the compiler, and others need a class that the old .NET does not have. For `init`, you can create this class:

```csharp
#if !NET5_0_OR_GREATER
namespace System.Runtime.CompilerServices
{
    internal static class IsExternalInit { }
}
#endif
```

With it, both compiled. Careful: Microsoft says that using a language newer than that of the version is **not supported**. It works for simple cases, and you are responsible for the tests.

The same happened with `union` and `closed`, from C# 15: they only compiled in `net10.0` after I created the missing classes. And whoever uses the library also needs C# 15.

### Test each version

```bash
dotnet test -f net10.0
dotnet test -f net8.0
```

`netstandard2.0` does not run on its own: test it through a real version, such as .NET Framework. And turn on [package validation](packaging-and-publishing-a-nuget-library), which warns if a method exists in one and is missing in the other.

## Trade-offs

- **Each version is more work**: each `#if` is a path that needs its own test.
- **Who is in the middle receives the oldest**: in the example, .NET 8 did not get anything from the modern code. Add `net8.0`, if they matter.
- **Leaving somebody out is a decision**: look at who uses the library before removing a version, and raise the first number when doing it.
- **`netstandard2.0` holds you back**: if nobody uses .NET Framework, take it out.

## Documentation Links

- [.NET Standard overview](https://learn.microsoft.com/en-us/dotnet/standard/net-standard)
- [Cross-platform targeting for .NET libraries](https://learn.microsoft.com/en-us/dotnet/standard/library-guidance/cross-platform-targeting)
- [Configure the C# language version](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/configure-language-version)
- [Target frameworks in SDK-style projects](https://learn.microsoft.com/en-us/dotnet/standard/frameworks)
- [Package validation overview](https://learn.microsoft.com/en-us/dotnet/fundamentals/apicompat/package-validation/overview)
