---
version: 1.1
updatedAt: 2026-12-24
title: "Source generators e código amigável a AOT"
summary: "Um atributo, e a busca em um texto foi de 97 para 13 ms. Como o compilador pode escrever código para você: regex, JSON e logs, e como fazer o seu próprio gerador."
---
## Objective

Procurei um padrão em um texto de 500 mil caracteres, 20 vezes:

| Como a `Regex` foi criada | Tempo |
|---|---|
| `new Regex(...)` | 97 ms |
| `new Regex(..., RegexOptions.Compiled)` | 21 ms |
| `[GeneratedRegex(...)]` | **13 ms** |

Na última, o compilador **escreveu o código C#** da busca, ao compilar o projeto. Isso é um **source generator**: um programa que roda dentro do compilador e acrescenta arquivos ao seu projeto.

Esta lição mostra os três que já vêm com o .NET, e como escrever um.

## Use Cases

- Usar JSON com [Native AOT](native-aot-and-its-limits) ou com um programa cortado.
- Acelerar uma regex que roda muitas vezes.
- Não escrever código repetido à mão.

## Deep Dive

Rodei tudo nos SDKs 10.0.405 e 11.0.101.

### Os três que já vêm prontos

A regra é sempre a mesma: marque com um atributo, e escreva `partial`, que significa "o resto está em outro arquivo".

**Regex:**

```csharp
public static partial class Patterns
{
    [GeneratedRegex(@"order-(\d+)")]
    public static partial Regex Order();
}
```

**JSON:** o jeito comum descobre as propriedades ao rodar. Este já as deixa prontas:

```csharp
[JsonSerializable(typeof(Item))]
partial class AppJson : JsonSerializerContext;

JsonSerializer.Serialize(item, AppJson.Default.Item);
```

**Logs:** não monta o texto se o nível está desligado:

```csharp
static partial class Log
{
    [LoggerMessage(Level = LogLevel.Information, Message = "Created order {Id}")]
    public static partial void OrderCreated(ILogger logger, int id);
}
```

### Vendo o que ele escreveu

No Visual Studio ou no Rider, use "Ir para a definição". Para gravar no disco:

```xml
<EmitCompilerGeneratedFiles>true</EmitCompilerGeneratedFiles>
<CompilerGeneratedFilesOutputPath>generated</CompilerGeneratedFilesOutputPath>
```

Cuidado: no segundo build, recebi dezenas de erros, como o `CS0102`. A pasta fica dentro do projeto, e tudo foi compilado duas vezes. Exclua-a:

```xml
<ItemGroup>
  <Compile Remove="generated/**" />
</ItemGroup>
```

### O tipo esquecido

Pedi o JSON de um tipo que não estava na lista, passando a lista. **Compilou**, e falhou ao rodar:

```text
InvalidOperationException: JsonTypeInfo metadata for type 'Other' was not provided
```

Para o compilador avisar quando alguém usa JSON do jeito antigo, ligue `<IsAotCompatible>true</IsAotCompatible>`. Os avisos são `IL2026` e `IL3050`. E prefira `AppJson.Default.Item`, como no exemplo: se o tipo não está na lista, nem compila.

### Fazendo o seu

É um projeto separado, em `netstandard2.0`, com o pacote `Microsoft.CodeAnalysis.CSharp`. Este escreve o `ToString` de uma classe:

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

Na aplicação:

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

Repare que a segunda etapa devolve só **textos**, e não objetos do compilador. Assim ele consegue comparar com a vez anterior, e não refaz tudo a cada tecla que você aperta.

## Trade-offs

- **Tudo é visto antes de rodar**: funciona com AOT, e o erro aparece cedo.
- **Ele só conhece o que existe ao compilar**: uma regex digitada pelo usuário precisa de `new Regex`.
- **Um gerador seu é caro de manter**: é difícil de depurar, e um lento deixa o editor lento. Faça só se a repetição é grande.
- **No .NET, um `record` já escreve o `ToString`**: o exemplo serve para aprender, e não para usar.

## Lab

Neste lab você escreve um pequeno gerador de código incremental e vê por que geradores são a alternativa amigável a AOT para reflection em tempo de execução. Para cada classe marcada com `[AutoToString]`, o seu gerador emite um método C# comum `ToDisplayString()` sem nenhuma reflection. Você recebe a estrutura pronta, com o `AutoToStringGenerator` e o `ReflectionBaseline` cheios de `NotImplementedException`, e os testes dirigem o gerador em memória com `CSharpGeneratorDriver`. A ideia central é sentir que o mesmo recurso feito em tempo de compilação não precisa de `[RequiresUnreferencedCode]`, enquanto a versão com reflection precisa.

**O cenário**

O problema é gerar `Person { Name=Ada, Age=36 }` a partir das propriedades públicas de uma classe, sem olhar tipos em tempo de execução.

- `AutoToStringGenerator.cs`: o `IIncrementalGenerator`, com o record `ClassModel` (só valores simples, nunca símbolos, nós de sintaxe ou `Location`), o atributo marcador `Gen.AutoToStringAttribute` e o diagnóstico `AUTOTS001`.
- `ReflectionBaseline.cs`: a versão por reflection do mesmo recurso, para comparar.

O projeto mira `net10.0` para os testes referenciarem o gerador direto. Um pacote de analisador de verdade precisaria mirar `netstandard2.0` e ser referenciado com `OutputItemType="Analyzer" ReferenceOutputAssembly="false"`. Os testes conferem trechos de texto, nomes de arquivo (hint names) e ids de diagnóstico, nunca arquivos inteiros nem tempo.

**O que você vai fazer, passo a passo**

1. **Adicionar o atributo (TODO-02).** Em `AddAttribute`, use `context.AddSource` com `AttributeSource` e o nome `AutoToStringAttribute.g.cs`, para o código do usuário escrever `[AutoToString]` sem referência extra.
2. **Montar o pipeline (TODO-03).** Em `BuildPipeline`, use `ForAttributeWithMetadataName` com um predicado barato (`node is ClassDeclarationSyntax`) e o transform `CreateModel`, e dê nome ao passo com `WithTrackingName(ModelStepName)`. É isso que permite o teste de incrementalidade: uma edição não relacionada deve dar `Cached` ou `Unchanged`.
3. **Criar o modelo (TODO-00).** Em `CreateModel`, leia o `INamedTypeSymbol` e preencha namespace (nulo se for global), nome, se é `partial` e a lista de propriedades públicas, de instância e com getter, em ordem de declaração.
4. **Renderizar (TODO-01).** Em `Render`, devolva o texto de `partial class X` com `ToDisplayString() => $"X {{ A={A}, B={B} }}"` (chaves literais dobradas), começando com `// <auto-generated/>`. Só string simples, sem reflection no código gerado.
5. **Emitir ou reportar (TODO-04).** Em `Emit`, se a classe não for `partial`, reporte `AUTOTS001` com o nome da classe e não gere nada. Caso contrário adicione `{Name}.g.cs`.
6. **O contraste com reflection (TODO-05).** Em `ReflectionBaseline.ToDisplayString`, produza o mesmo texto com `GetType().GetProperties()`. O método carrega `[RequiresUnreferencedCode]`, que é o que o analisador IL2026 mostra aos chamadores.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar por que o código gerado não tem `GetProperties` nem `typeof`, por que o modelo precisa ser equatable por valor e por que a edição de outro arquivo não recalcula o modelo.

**Desafios opcionais**

- **TODO-06:** suporte `[AutoToStringIgnore]` em propriedades. Adicione um segundo atributo (`Gen.AutoToStringIgnoreAttribute`, hint name `AutoToStringIgnoreAttribute.g.cs`) em `AddAttribute` e pule essas propriedades em `CreateModel`. Fora dos testes, ligue `EmitCompilerGeneratedFiles` num projeto consumidor e leia o arquivo gerado.

**Pré-requisitos:** C# básico, atributos e classes `partial`, a noção de que reflection e geração de código em runtime são invisíveis ao trimmer e ao Native AOT, e o .NET 10 SDK (o lab usa o pacote `Microsoft.CodeAnalysis.CSharp` 5.0.0).

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Cada método lança `NotImplementedException` com um comentário `TODO-NN` explicando o passo, então os testes vermelhos são o seu checklist.

## Documentation Links

- [Roslyn SDK and source generators overview](https://learn.microsoft.com/en-us/dotnet/csharp/roslyn-sdk/)
- [Incremental generators cookbook](https://github.com/dotnet/roslyn/blob/main/docs/features/incremental-generators.cookbook.md)
- [.NET regular expression source generators](https://learn.microsoft.com/en-us/dotnet/standard/base-types/regular-expression-source-generators)
- [System.Text.Json source generation](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/source-generation)
- [Compile-time logging source generation](https://learn.microsoft.com/en-us/dotnet/core/extensions/logging/source-generation)
- [Introduction to AOT warnings](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/fixing-warnings)
