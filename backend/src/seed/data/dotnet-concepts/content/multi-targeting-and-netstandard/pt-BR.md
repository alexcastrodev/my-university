---
version: 1.2
updatedAt: 2026-12-24
title: "Multi-targeting e .NET Standard"
summary: "O mesmo pacote rodou um código em uma aplicação .NET 10, e outro em uma .NET 8. Como atender versões velhas e novas com uma biblioteca só, e quando isso não vale a pena."
---
## Objective

Uma biblioteca pode ser compilada várias vezes, uma para cada versão do .NET, e ir em um pacote só. Instalei o mesmo pacote em duas aplicações:

| Aplicação | O que imprimiu |
|---|---|
| .NET 10 | `net10 path: True` |
| .NET 8 | `fallback path: True` |

Cada uma recebeu uma `.dll` diferente. Isso se chama **multi-targeting**.

Só serve para quem faz **bibliotecas**. Se o seu projeto é uma aplicação, escolha uma versão e seja feliz.

## Use Cases

- Uma biblioteca usada por sistemas antigos, em .NET Framework 4.8.
- Aproveitar o que é novo, sem abandonar quem ainda não atualizou.

## Deep Dive

### Compilando para duas versões

Repare no **s** de `TargetFrameworks`:

```xml
<TargetFrameworks>netstandard2.0;net10.0</TargetFrameworks>
```

O pacote vem com duas pastas, `lib/netstandard2.0` e `lib/net10.0`. O NuGet entrega a mais próxima que serve. Como não há pasta para o .NET 8, ele recebeu a mais antiga, a `netstandard2.0`.

### Código diferente para cada uma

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

Prefira `NET10_0_OR_GREATER`, e não `NET10_0`: assim continua valendo quando você acrescentar o .NET 11.

### O que escolher?

| A sua biblioteca é para | Use |
|---|---|
| As suas próprias aplicações | Só `net10.0` |
| Qualquer um no .NET atual | A mais antiga ainda [suportada](dotnet-support-lifecycle-and-choosing-a-target) |
| Também .NET Framework | `netstandard2.0;net10.0` |

O `netstandard2.0` é uma lista de coisas que existem em **todas** as versões, até no .NET Framework. Funciona em todo lugar, e em troca tem menos coisas. Ele não recebe mais novidades. E pule o `netstandard2.1`: o .NET Framework não o suporta.

### C# novo em .NET velho

No `netstandard2.0`, a linguagem padrão é o C# 7.3, de 2018. Tentei usar o `init`:

```text
error CS8370: Feature 'init-only setters' is not available in C# 7.3.
```

Pus `<LangVersion>13.0</LangVersion>`, e o erro virou outro:

```text
error CS0518: Predefined type 'System.Runtime.CompilerServices.IsExternalInit' is not defined
```

Ou seja, alguns recursos precisam só do compilador, e outros precisam de uma classe que o .NET antigo não tem. Para o `init`, você pode criar essa classe:

```csharp
#if !NET5_0_OR_GREATER
namespace System.Runtime.CompilerServices
{
    internal static class IsExternalInit { }
}
#endif
```

Com ela, os dois compilaram. Cuidado: a Microsoft diz que usar uma linguagem mais nova que a da versão **não é suportado**. Funciona para casos simples, e os testes são por sua conta.

O mesmo aconteceu com `union` e `closed`, do C# 15: eles só compilaram no `net10.0` depois que criei as classes que faltavam. E quem usa a biblioteca também precisa do C# 15.

### Teste cada versão

```bash
dotnet test -f net10.0
dotnet test -f net8.0
```

O `netstandard2.0` não roda sozinho: teste-o através de uma versão real, como o .NET Framework. E ligue a [validação do pacote](packaging-and-publishing-a-nuget-library), que avisa se um método existe em uma e falta na outra.

## Trade-offs

- **Cada versão é mais trabalho**: cada `#if` é um caminho que precisa do seu próprio teste.
- **Quem está no meio recebe a mais antiga**: no exemplo, o .NET 8 não ganhou nada do código moderno. Acrescente `net8.0`, se eles importam.
- **Deixar alguém de fora é uma decisão**: veja quem usa a biblioteca antes de tirar uma versão, e suba o primeiro número ao fazer isso.
- **O `netstandard2.0` segura você**: se ninguém usa .NET Framework, tire.

## Documentation Links

- [.NET Standard overview](https://learn.microsoft.com/en-us/dotnet/standard/net-standard)
- [Cross-platform targeting for .NET libraries](https://learn.microsoft.com/en-us/dotnet/standard/library-guidance/cross-platform-targeting)
- [Configure the C# language version](https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/configure-language-version)
- [Target frameworks in SDK-style projects](https://learn.microsoft.com/en-us/dotnet/standard/frameworks)
- [Package validation overview](https://learn.microsoft.com/en-us/dotnet/fundamentals/apicompat/package-validation/overview)
