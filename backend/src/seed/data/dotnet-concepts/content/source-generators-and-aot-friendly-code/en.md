---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I searched for a pattern in a text of 500 thousand characters, 20 times:

| How the `Regex` was created | Time |
|---|---|
| `new Regex(...)` | 97 ms |
| `new Regex(..., RegexOptions.Compiled)` | 21 ms |
| `[GeneratedRegex(...)]` | **13 ms** |

In the last one, the compiler **wrote the C# code** of the search, when building the project. This is a **source generator**: a program that runs inside the compiler and adds files to your project.

This lesson shows the three that come ready with .NET, and how to write one.

## Use Cases

- Using JSON with [Native AOT](native-aot-and-its-limits) or with a trimmed program.
- Speeding up a regex that runs many times.
- Not writing repeated code by hand.

## Deep Dive

I ran everything on SDKs 10.0.405 and 11.0.101.

### The three that come ready

The rule is always the same: mark with an attribute, and write `partial`, which means "the rest is in another file".

**Regex:**

```csharp
public static partial class Patterns
{
    [GeneratedRegex(@"order-(\d+)")]
    public static partial Regex Order();
}
```

**JSON:** the usual way discovers the properties when running. This one already leaves them ready:

```csharp
[JsonSerializable(typeof(Item))]
partial class AppJson : JsonSerializerContext;

JsonSerializer.Serialize(item, AppJson.Default.Item);
```

**Logs:** it does not assemble the text if the level is off:

```csharp
static partial class Log
{
    [LoggerMessage(Level = LogLevel.Information, Message = "Created order {Id}")]
    public static partial void OrderCreated(ILogger logger, int id);
}
```

### Seeing what it wrote

In Visual Studio or Rider, use "Go to definition". To save it to disk:

```xml
<EmitCompilerGeneratedFiles>true</EmitCompilerGeneratedFiles>
<CompilerGeneratedFilesOutputPath>generated</CompilerGeneratedFilesOutputPath>
```

Careful: in the second build, I received dozens of errors, such as `CS0102`. The folder is inside the project, and everything was compiled twice. Exclude it:

```xml
<ItemGroup>
  <Compile Remove="generated/**" />
</ItemGroup>
```

### The forgotten type

I asked for the JSON of a type that was not in the list, passing the list. It **compiled**, and failed when running:

```text
InvalidOperationException: JsonTypeInfo metadata for type 'Other' was not provided
```

To have the compiler warn when somebody uses JSON the old way, turn on `<IsAotCompatible>true</IsAotCompatible>`. The warnings are `IL2026` and `IL3050`. And prefer `AppJson.Default.Item`, as in the example: if the type is not in the list, it does not even compile.

### Making your own

It is a separate project, in `netstandard2.0`, with the package `Microsoft.CodeAnalysis.CSharp`. This one writes the `ToString` of a class:

```csharp
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;

[Generator]
public sealed class ToStringGenerator : IIncrementalGenerator
{
    public void Initialize(IncrementalGeneratorInitializationContext context)
    {
        context.RegisterPostInitializationOutput(c => c.AddSource("AutoToString.g.cs",
            "class AutoToStringAttribute : System.Attribute;"));

        var classes = context.SyntaxProvider.ForAttributeWithMetadataName("AutoToStringAttribute",
            (node, _) => node is ClassDeclarationSyntax,
            (ctx, _) => (Name: ctx.TargetSymbol.Name, Fields: string.Join(", ",
                ((INamedTypeSymbol)ctx.TargetSymbol).GetMembers().OfType<IPropertySymbol>()
                    .Select(p => $"{p.Name}={{{p.Name}}}"))));

        context.RegisterSourceOutput(classes, (output, c) => output.AddSource($"{c.Name}.g.cs",
            $"partial class {c.Name} {{ public override string ToString() => $\"{c.Name}: {c.Fields}\"; }}"));
    }
}
```

In the application:

```xml
<ProjectReference Include="../Gen/Gen.csproj"
                  OutputItemType="Analyzer" ReferenceOutputAssembly="false" />
```

```csharp
System.Console.WriteLine(new Person { Name = "Ada", Age = 36 });

[AutoToString]
partial class Person
{
    public string Name { get; set; }
    public int Age { get; set; }
}
```

```text
Person: Name=Ada, Age=36
```

Notice that the second step returns only **texts**, and not objects of the compiler. This way it can compare with the previous time, and not redo everything at each key that you press.

## Trade-offs

- **Everything is seen before running**: it works with AOT, and the error appears early.
- **It only knows what exists when compiling**: a regex typed by the user needs `new Regex`.
- **Your own generator is expensive to maintain**: it is difficult to debug, and a slow one makes the editor slow. Do it only if the repetition is large.
- **In .NET, a `record` already writes the `ToString`**: the example is good for learning, and not for using.

## Lab

In this lab you write a small incremental source generator and see why generators are the AOT-friendly alternative to runtime reflection. For every class marked with `[AutoToString]`, your generator emits a plain C# `ToDisplayString()` method with no reflection in it. You receive the structure ready, with `AutoToStringGenerator` and `ReflectionBaseline` full of `NotImplementedException`, and the tests drive the generator in memory with `CSharpGeneratorDriver`. The core idea is to feel that the same feature built at compile time needs no `[RequiresUnreferencedCode]`, while the reflection version does.

**The scenario**

The problem is producing `Person { Name=Ada, Age=36 }` from the public properties of a class, without inspecting types at run time.

- `AutoToStringGenerator.cs`: the `IIncrementalGenerator`, with the `ClassModel` record (simple values only, never symbols, syntax nodes or `Location`), the marker attribute `Gen.AutoToStringAttribute` and the `AUTOTS001` diagnostic.
- `ReflectionBaseline.cs`: the reflection version of the same feature, for comparison.

The project targets `net10.0` so the tests can reference the generator directly. A real analyzer package would target `netstandard2.0` and be referenced with `OutputItemType="Analyzer" ReferenceOutputAssembly="false"`. The tests check text snippets, file hint names and diagnostic ids, never whole files or timing.

**What you will do, step by step**

1. **Add the attribute (TODO-02).** In `AddAttribute`, use `context.AddSource` with `AttributeSource` and the name `AutoToStringAttribute.g.cs`, so user code can write `[AutoToString]` without an extra reference.
2. **Build the pipeline (TODO-03).** In `BuildPipeline`, use `ForAttributeWithMetadataName` with a cheap predicate (`node is ClassDeclarationSyntax`) and the `CreateModel` transform, and name the step with `WithTrackingName(ModelStepName)`. That is what makes the incrementality test possible: an unrelated edit must give `Cached` or `Unchanged`.
3. **Create the model (TODO-00).** In `CreateModel`, read the `INamedTypeSymbol` and fill in the namespace (null for global), the name, whether it is `partial`, and the list of public, instance properties with a getter, in declaration order.
4. **Render (TODO-01).** In `Render`, return the text of `partial class X` with `ToDisplayString() => $"X {{ A={A}, B={B} }}"` (literal braces doubled), starting with `// <auto-generated/>`. Plain strings only, no reflection in the generated code.
5. **Emit or report (TODO-04).** In `Emit`, if the class is not `partial`, report `AUTOTS001` with the class name and generate nothing. Otherwise add `{Name}.g.cs`.
6. **The reflection contrast (TODO-05).** In `ReflectionBaseline.ToDisplayString`, produce the same text with `GetType().GetProperties()`. The method carries `[RequiresUnreferencedCode]`, which is what the IL2026 analyzer shows to callers.

**How you know you are done**

`dotnet test` is green. You should be able to explain why the generated code has no `GetProperties` or `typeof`, why the model must be value-equatable, and why editing another file does not recompute the model.

**Optional challenges**

- **TODO-06:** support `[AutoToStringIgnore]` on properties. Add a second attribute (`Gen.AutoToStringIgnoreAttribute`, hint name `AutoToStringIgnoreAttribute.g.cs`) in `AddAttribute` and skip those properties in `CreateModel`. Outside the tests, turn on `EmitCompilerGeneratedFiles` in a consuming project and read the generated file.

**Prerequisites:** basic C#, attributes and `partial` classes, the idea that reflection and runtime code generation are invisible to the trimmer and to Native AOT, and the .NET 10 SDK (the lab uses the `Microsoft.CodeAnalysis.CSharp` 5.0.0 package).

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. Each method throws `NotImplementedException` with a `TODO-NN` comment explaining the step, so the red tests are your checklist.

## Documentation Links

- [Roslyn SDK and source generators overview](https://learn.microsoft.com/en-us/dotnet/csharp/roslyn-sdk/)
- [Incremental generators cookbook](https://github.com/dotnet/roslyn/blob/main/docs/features/incremental-generators.cookbook.md)
- [.NET regular expression source generators](https://learn.microsoft.com/en-us/dotnet/standard/base-types/regular-expression-source-generators)
- [System.Text.Json source generation](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/source-generation)
- [Compile-time logging source generation](https://learn.microsoft.com/en-us/dotnet/core/extensions/logging/source-generation)
- [Introduction to AOT warnings](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/fixing-warnings)
