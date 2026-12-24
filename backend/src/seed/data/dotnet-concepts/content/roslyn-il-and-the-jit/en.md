---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I called the same method many times, and measured:

| Moment | Time of each call |
|---|---|
| Right at the beginning | about 10 µs |
| After many calls | about **0.5 µs** |

Nothing changed in the code. It is .NET that compiles your program **twice**: once in the build, and again while it runs, better and better.

That is why the first requests after a deploy are slower, and why measuring a method only once gives a wrong number.

## Use Cases

- Understanding why the application starts slow and then improves.
- Measuring performance without being deceived.
- Seeing what the compiler did with your code.

## Deep Dive

I ran everything with .NET 10 on a Mac.

### The path of the code

```text
your C#  ->  Roslyn  ->  IL (inside the .dll)  ->  JIT  ->  machine code
             in the build                       when running
```

- **Roslyn** is the C# compiler.
- **IL** is an intermediate code, the same for any processor.
- The **JIT** converts it to the language of the processor, when each method is called for the first time.

If you know Java: it is the same idea as `javac`, bytecode and HotSpot.

### Seeing the IL

```bash
dotnet tool install ilspycmd --tool-path ./tools
./tools/ilspycmd -il bin/Release/net10.0/App.dll
```

For `a + b`:

```text
.method public hidebysig static int32 Add (int32 a, int32 b)
    ldarg.0      // take a
    ldarg.1      // take b
    add
    ret
```

Without the `-il`, the tool gives your C# back almost the same. In other words: **never keep a password inside the program**.

### Why it improves with time

| Phase | What the JIT does |
|---|---|
| **Tier 0** | Compiles quickly, without optimizing, so that the program starts soon |
| **With measurement** | Notes which paths you really use |
| **Tier 1** | Compiles again, optimized, with these notes |

It only optimizes what is called a lot. And if you call a method only once, but it has a huge loop, the exchange happens in the middle of the loop (it is called OSR).

To see it happening:

```bash
DOTNET_JitStdOutFile=jit.txt DOTNET_JitDisasmSummary=1 dotnet App.dll
```

```text
Calc:Sum(int[]) [Instrumented Tier0, code size=256]
Calc:Sum(int[]) [Tier1-OSR, code size=120]
Calc:Sum(int[]) [Tier1 with Dynamic PGO, code size=100]
```

### Arriving compiled: ReadyToRun

You can send the machine code ready, together with the IL:

```bash
dotnet publish -c Release -r linux-x64 --self-contained false -p:PublishReadyToRun=true
```

| | First call of a small method | The other method, at the beginning |
|---|---|---|
| Normal | about 32 µs | about 10 µs |
| ReadyToRun | about **4.5 µs** | about **0.6 µs** |

.NET itself already comes like this. In one of my programs, the JIT compiled only 15 methods. Turning this off, it became 843.

## Trade-offs

- **Do not measure with a single call**: you would be measuring the slow phase. Use BenchmarkDotNet, which warms up first.
- **ReadyToRun makes the files larger**: it is worth it when the start matters. After warming up, it makes no difference.
- **`TieredCompilation=false`** optimizes everything from the start, but the application takes longer to go up and loses the notes of real use. Rarely worth it.
- **For the fastest start of all**, there is [Native AOT](native-aot-and-its-limits), which has no JIT, and has more limits.

## Lab

In this lab you use the C# compiler as a library. The project structure is ready and the methods of `CompilerPipeline`, `IlInspector` and `SyntaxAndJit` throw `NotImplementedException`. Your job is to implement them so you can compile C# text in memory, run the result, and then read the IL and the metadata Roslyn produced. The core idea is to see with your own eyes that the whole pipeline is inspectable data: `checked` becomes `add.ovf`, Debug and Release produce different IL, the syntax does not know what the semantic model knows, and the JIT hints live in metadata.

**The scenario**

You write the tools that "open the box" of the compiler, and the tests use a small `Calc` class (`Add`, `AddChecked`, `Twice`) as the guinea pig.

- `CompilerPipeline.cs`: `Compile` turns C# text into an assembly `byte[]` (with diagnostics) and `Run` loads that assembly and invokes a static method.
- `IlInspector.cs`: `GetMethodIl` reads the IL bytes of a method straight from the metadata and `ReadOpCodes` turns those bytes into a list of opcodes.
- `SyntaxAndJit.cs`: queries on the syntax tree and the semantic model, plus reading `MethodImplAttributes`. The `Hints` class (`Cold`, `Hot`, `Plain`) is already provided.

The tests only compare opcodes and diagnostics, never byte sizes or timing, so they do not depend on the compiler version.

**What you will do, step by step**

1. **Compile in memory (TODO-00).** In `Compile`, use `CSharpSyntaxTree.ParseText`, `CSharpCompilation.Create` with `References` and `CSharpCompilationOptions(kind, optimizationLevel: optimization)`, and `Emit` into a `MemoryStream`. Errors such as `CS0029` come back as diagnostics, not exceptions, and `Image` stays null.
2. **Run and unload (TODO-01).** In `Run`, load the image into a collectible `AssemblyLoadContext`, find the public static method with reflection and invoke it. Always call `Unload()`, even if the call throws, and do not unwrap the `TargetInvocationException`.
3. **Read IL without loading (TODO-03).** In `GetMethodIl`, use `PEReader` and `MetadataReader` to find the type and the method and return `GetMethodBody(...).GetILBytes()`. A missing method must throw `ArgumentException`.
4. **Decode opcodes (TODO-02).** In `ReadOpCodes`, walk the bytes: the `0xFE` prefix means a two-byte opcode, and each operand is skipped according to `OperandType` (0, 1, 2, 4 or 8 bytes, plus the special case of `InlineSwitch`).
5. **Syntax versus semantics (TODO-04).** `DeclaredMethodNames` only needs the syntax tree. `TypeOfInitializer` needs a compilation and asks `GetSemanticModel` for the type of `1 + 2L`: only it knows that is a `long`.
6. **JIT hints (TODO-05).** In `GetImplFlags`, return `GetMethodImplementationFlags()` and notice that `NoInlining` and `AggressiveInlining` are metadata you can read without running anything.

**How you know you are done**

`dotnet test` is green (the two `Bonus_` tests only pass if you do the optional items). You should be able to explain why `AddChecked` has `add.ovf` and `Add` does not, and why the Debug IL has `nop` and the Release IL does not.

**Optional challenges**

- **TODO-06:** `GetEntryPointName` reads the entry point token from the PE header. For top-level statements the name is `<Main>$`, and for a library the result is null.
- **TODO-07:** `ForceJit` calls `RuntimeHelpers.PrepareMethod`. Then, outside the tests, run your app with `DOTNET_TieredCompilation=0` and with `DOTNET_TieredPGO=0` and write down which parts of the JIT pipeline you changed. Do not measure time in a unit test.

**Prerequisites:** basic C# and reflection, the idea that C# compiles to IL and the JIT compiles the IL on first call, and the .NET 10 SDK (the lab uses the `Microsoft.CodeAnalysis.CSharp` 5.0.0 package).

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. Every method starts by throwing `NotImplementedException` and each TODO is described in a comment inside the method, so the red tests show what is left.

## Documentation Links

- [Managed execution process, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/managed-execution-process) (doc)
- [Compilation config settings (tiered compilation, quick JIT, ReadyToRun, PGO), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/runtime-config/compilation) (doc)
- [What's new in .NET 8 runtime (dynamic PGO on by default), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-8/runtime) (doc)
- [What's new in .NET 7 (on-stack replacement), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-7) (doc)
- [ReadyToRun deployment overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/ready-to-run) (doc)
- [Viewing JIT dumps (JitDisasm, JitDisasmSummary), dotnet/runtime](https://github.com/dotnet/runtime/blob/main/docs/design/coreclr/jit/viewing-jit-dumps.md) (doc)
