---
version: 1.1
updatedAt: 2026-12-24
title: "Do Código-Fonte ao Código de Máquina: Roslyn, IL e o JIT"
summary: "O mesmo método levou 10 microssegundos no começo e 0,5 depois, sem nenhuma mudança no código. O que acontece com o seu C# entre o build e o processador."
---
## Objective

Chamei o mesmo método muitas vezes, e medi:

| Momento | Tempo de cada chamada |
|---|---|
| Logo no começo | cerca de 10 µs |
| Depois de muitas chamadas | cerca de **0,5 µs** |

Nada mudou no código. É o .NET que compila o seu programa **duas vezes**: uma no build, e outra enquanto ele roda, cada vez melhor.

Por isso as primeiras requisições depois de um deploy são mais lentas, e por isso medir um método uma vez só dá um número errado.

## Use Cases

- Entender por que a aplicação começa lenta e depois melhora.
- Medir desempenho sem se enganar.
- Ver o que o compilador fez com o seu código.

## Deep Dive

Rodei tudo com .NET 10 em um Mac.

### O caminho do código

```text
seu C#  ->  Roslyn  ->  IL (dentro da .dll)  ->  JIT  ->  código de máquina
            no build                          ao rodar
```

- O **Roslyn** é o compilador do C#.
- O **IL** é um código intermediário, igual para qualquer processador.
- O **JIT** o converte para a linguagem do processador, quando cada método é chamado pela primeira vez.

Se você conhece Java: é a mesma ideia do `javac`, do bytecode e do HotSpot.

### Vendo o IL

```bash
dotnet tool install ilspycmd --tool-path ./tools
./tools/ilspycmd -il bin/Release/net10.0/App.dll
```

Para `a + b`:

```text
.method public hidebysig static int32 Add (int32 a, int32 b)
    ldarg.0      // pega a
    ldarg.1      // pega b
    add
    ret
```

Sem o `-il`, a ferramenta devolve o seu C# quase igual. Ou seja: **nunca guarde uma senha dentro do programa**.

### Por que melhora com o tempo

| Fase | O que o JIT faz |
|---|---|
| **Tier 0** | Compila rápido, sem otimizar, para o programa começar logo |
| **Com medição** | Anota quais caminhos você usa de verdade |
| **Tier 1** | Compila de novo, otimizado, com essas anotações |

Ele só otimiza o que é muito chamado. E se você chama um método uma vez só, mas ele tem um laço enorme, a troca acontece no meio do laço (isso se chama OSR).

Para ver acontecendo:

```bash
DOTNET_JitStdOutFile=jit.txt DOTNET_JitDisasmSummary=1 dotnet App.dll
```

```text
Calc:Sum(int[]) [Instrumented Tier0, code size=256]
Calc:Sum(int[]) [Tier1-OSR, code size=120]
Calc:Sum(int[]) [Tier1 with Dynamic PGO, code size=100]
```

### Chegando já compilado: ReadyToRun

Você pode mandar o código de máquina pronto, junto com o IL:

```bash
dotnet publish -c Release -r linux-x64 --self-contained false -p:PublishReadyToRun=true
```

| | Primeira chamada de um método pequeno | O outro método, no começo |
|---|---|---|
| Normal | cerca de 32 µs | cerca de 10 µs |
| ReadyToRun | cerca de **4,5 µs** | cerca de **0,6 µs** |

O próprio .NET já vem assim. Em um dos meus programas, o JIT compilou só 15 métodos. Desligando isso, viraram 843.

## Trade-offs

- **Não meça com uma chamada só**: você mediria a fase lenta. Use o BenchmarkDotNet, que aquece antes.
- **O ReadyToRun deixa os arquivos maiores**: vale quando o início importa. Depois de aquecer, não faz diferença.
- **`TieredCompilation=false`** otimiza tudo desde o início, mas a aplicação demora mais a subir e perde as anotações do uso real. Raramente vale a pena.
- **Para o início mais rápido de todos**, existe o [Native AOT](native-aot-and-its-limits), que não tem JIT, e tem mais limites.

## Lab

Neste lab você usa o compilador de C# como biblioteca. O projeto já tem a estrutura pronta e os métodos de `CompilerPipeline`, `IlInspector` e `SyntaxAndJit` lançam `NotImplementedException`. O seu trabalho é implementá-los para compilar texto C# em memória, executar o resultado e depois ler o IL e os metadados que o Roslyn gerou. A ideia central é ver com os próprios olhos que o pipeline inteiro é dado inspecionável: `checked` vira `add.ovf`, Debug e Release geram IL diferente, a sintaxe não sabe o que o modelo semântico sabe, e as dicas para o JIT estão nos metadados.

**O cenário**

Você escreve as ferramentas que "abrem a caixa" do compilador, e os testes usam uma classe `Calc` pequena (`Add`, `AddChecked`, `Twice`) como cobaia.

- `CompilerPipeline.cs`: `Compile` transforma texto C# em um `byte[]` de assembly (com diagnósticos) e `Run` carrega esse assembly e executa um método estático.
- `IlInspector.cs`: `GetMethodIl` lê os bytes de IL de um método direto dos metadados e `ReadOpCodes` converte esses bytes numa lista de opcodes.
- `SyntaxAndJit.cs`: consultas na árvore de sintaxe e no modelo semântico, mais a leitura de `MethodImplAttributes`. A classe `Hints` (`Cold`, `Hot`, `Plain`) já vem pronta.

Os testes só comparam opcodes e diagnósticos, nunca tamanhos de bytes nem tempo, então não dependem da versão do compilador.

**O que você vai fazer, passo a passo**

1. **Compilar em memória (TODO-00).** Em `Compile`, use `CSharpSyntaxTree.ParseText`, `CSharpCompilation.Create` com `References` e `CSharpCompilationOptions(kind, optimizationLevel: optimization)`, e `Emit` num `MemoryStream`. Erros como `CS0029` voltam como diagnósticos, sem exceção, e `Image` fica nulo.
2. **Executar e descarregar (TODO-01).** Em `Run`, carregue a imagem num `AssemblyLoadContext` coletável, ache o método público estático por reflection e invoque. Sempre chame `Unload()`, mesmo se a chamada lançar, e não desembrulhe a `TargetInvocationException`.
3. **Ler o IL sem carregar (TODO-03).** Em `GetMethodIl`, use `PEReader` e `MetadataReader` para achar o tipo e o método e devolver `GetMethodBody(...).GetILBytes()`. Método inexistente deve lançar `ArgumentException`.
4. **Decodificar opcodes (TODO-02).** Em `ReadOpCodes`, ande pelos bytes: o prefixo `0xFE` indica opcode de dois bytes, e cada operando é pulado conforme `OperandType` (0, 1, 2, 4 ou 8 bytes, e o caso especial de `InlineSwitch`).
5. **Sintaxe versus semântica (TODO-04).** `DeclaredMethodNames` só precisa da árvore de sintaxe. `TypeOfInitializer` precisa compilar e perguntar ao `GetSemanticModel` o tipo de `1 + 2L`: só ele sabe que é `long`.
6. **Dicas para o JIT (TODO-05).** Em `GetImplFlags`, devolva `GetMethodImplementationFlags()` e perceba que `NoInlining` e `AggressiveInlining` são metadados legíveis sem executar nada.

**Como saber que terminou**

`dotnet test` fica verde (os dois testes `Bonus_` só passam se você fizer os opcionais). Você deve conseguir explicar por que `AddChecked` tem `add.ovf` e `Add` não, e por que o IL de Debug tem `nop` e o de Release não.

**Desafios opcionais**

- **TODO-06:** `GetEntryPointName` lê o token do ponto de entrada no cabeçalho PE. Para top-level statements o nome é `<Main>$`, e para uma biblioteca o resultado é nulo.
- **TODO-07:** `ForceJit` chama `RuntimeHelpers.PrepareMethod`. Depois, fora dos testes, rode seu app com `DOTNET_TieredCompilation=0` e com `DOTNET_TieredPGO=0` e anote quais partes do pipeline do JIT você mudou. Não meça tempo num teste unitário.

**Pré-requisitos:** C# básico e reflection, a noção de que C# compila para IL e o JIT compila o IL na primeira chamada, e o .NET 10 SDK (o lab usa o pacote `Microsoft.CodeAnalysis.CSharp` 5.0.0).

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Todos os métodos começam lançando `NotImplementedException` e cada TODO está num comentário dentro do método, então os testes vermelhos mostram o que falta.

## Documentation Links

- [Managed execution process, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/managed-execution-process) (doc)
- [Compilation config settings (tiered compilation, quick JIT, ReadyToRun, PGO), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/runtime-config/compilation) (doc)
- [What's new in .NET 8 runtime (dynamic PGO on by default), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-8/runtime) (doc)
- [What's new in .NET 7 (on-stack replacement), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-7) (doc)
- [ReadyToRun deployment overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/ready-to-run) (doc)
- [Viewing JIT dumps (JitDisasm, JitDisasmSummary), dotnet/runtime](https://github.com/dotnet/runtime/blob/main/docs/design/coreclr/jit/viewing-jit-dumps.md) (doc)
