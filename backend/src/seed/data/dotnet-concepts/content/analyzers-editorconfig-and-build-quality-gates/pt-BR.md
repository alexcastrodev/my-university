---
version: 1.1
updatedAt: 2026-12-24
title: "Analyzers, .editorconfig e quality gates no build"
summary: "O mesmo arquivo pequeno teve 1 aviso, ou 13, ou 18, mudando uma linha do projeto. Como fazer o .NET achar erros ao compilar, e impedir que eles entrem na branch principal."
---
## Objective

Este código compila, e tem vários problemas:

```csharp
public class Orders
{
    public string Format(decimal value) => value.ToString();
    public async Task SaveAsync(CancellationToken ct)
    {
        await Task.Delay(10);
        try { int.Parse("x"); }
        catch (Exception ex) { throw ex; }
    }
}
```

Ele ignora o cancelamento, perde a origem do erro (`throw ex`), e formata o número conforme o idioma do servidor. O .NET já sabe achar tudo isso, mas **por padrão só avisa sobre um**:

| `AnalysisMode` | Avisos no meu arquivo de teste |
|---|---|
| Padrão | 1 |
| `Minimum` | 9 |
| `Recommended` | **13** |
| `All` | 18 |

Esses verificadores se chamam **analyzers**. Esta lição mostra como ligá-los no projeto todo, e como fazer o pipeline recusar código ruim.

## Use Cases

- Achar erros antes da revisão.
- Ter o mesmo estilo no time todo, sem discutir em cada PR.
- Pôr um projeto antigo em ordem, aos poucos.

## Deep Dive

Repeti as contagens nos SDKs 10.0.405 e 11.0.101, e foram iguais.

### Uma configuração pronta

No `Directory.Build.props`, na [raiz do repositório](sdk-style-projects-msbuild-and-directory-build-props):

```xml
<Project>
  <PropertyGroup>
    <Nullable>enable</Nullable>
    <AnalysisMode>Recommended</AnalysisMode>
    <EnforceCodeStyleInBuild>true</EnforceCodeStyleInBuild>
    <WarningsAsErrors>$(WarningsAsErrors);nullable</WarningsAsErrors>
  </PropertyGroup>
  <PropertyGroup Condition="'$(CI)' == 'true'">
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
</Project>
```

O que ela faz:

- Na sua máquina, os problemas são **avisos**, e não param o seu trabalho.
- No pipeline, a variável `CI` existe, e eles viram **erros**. O GitHub Actions já a define.
- Um possível `null` é sempre um erro.

Prefiro o `Recommended`. O modo `All` acrescenta regras que só fazem sentido para bibliotecas, como pedir `ConfigureAwait` em todo lugar.

### Duas famílias de regras

| Família | Exemplo | Conferida no build? |
|---|---|---|
| **CA**: qualidade | `CA2200`: `throw ex` perde a origem | Sim |
| **IDE**: estilo | `IDE0161`: formato do namespace | **Só** com `EnforceCodeStyleInBuild` |

Testei a segunda: sem essa linha, nenhum aviso de estilo apareceu no `dotnet build`, mesmo configurado.

### Escolhendo regra por regra

No arquivo `.editorconfig`:

```ini
[*.cs]
csharp_style_namespace_declarations = file_scoped:warning
dotnet_diagnostic.CA1822.severity = none

[Legacy/**.cs]
dotnet_diagnostic.CA1305.severity = none
```

Para ignorar um caso só, escreva o motivo ao lado:

```csharp
[SuppressMessage("Performance", "CA1822", Justification = "Trocado nos testes")]
```

### Corrigindo sozinho

```bash
dotnet format                          # corrige o que consegue
dotnet format --verify-no-changes      # só confere: use no pipeline
```

O segundo termina com o código 2 se há algo a corrigir, e o pipeline para.

### Uma surpresa com o `TreatWarningsAsErrors`

Ele também conta os **avisos de segurança dos pacotes**. Usei um pacote antigo, e o build virou erro: `NU1903`. Então, um dia o pipeline pode parar sem ninguém mudar o código, porque descobriram uma falha naquela noite.

Se você não quer isso:

```xml
<WarningsNotAsErrors>NU1901;NU1902;NU1903;NU1904</WarningsNotAsErrors>
```

Mas olhe esses avisos em outro lugar, como o Dependabot.

## Trade-offs

- **Em um projeto antigo, não ligue tudo de uma vez**: centenas de avisos fazem todo mundo ignorar todos. Comece pelo `nullable`, ou por uma pasta.
- **Um SDK novo traz regras novas**: fixe com `<AnalysisLevel>10.0</AnalysisLevel>`, e mude quando quiser.
- **O `NoWarn` esconde sem deixar rastro**: prefira o `SuppressMessage`, com o motivo.
- **Analyzers não substituem testes**: eles veem a forma do código, e não se a conta está certa.

## Documentation Links

- [Code analysis in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/overview) (doc)
- [Configure code analysis rules, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/configuration-options) (doc)
- [Configuration files for code analysis rules, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/configuration-files) (doc)
- [Suppress code analysis warnings, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/suppress-warnings) (doc)
- [MSBuild properties for Microsoft.NET.Sdk, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/project-sdk/msbuild-props) (doc)
- [dotnet format command, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-format) (doc)
