---
version: 1.1
updatedAt: 2026-12-24
title: "Projetos SDK-Style, MSBuild e Directory.Build.props"
summary: "Um arquivo de projeto de uma linha virou 17.836 linhas quando pedi para o MSBuild mostrar tudo. De onde vêm essas configurações, e como escrevê-las uma vez só para todos os projetos."
---
## Objective

Isto é um projeto completo:

```xml
<Project Sdk="Microsoft.NET.Sdk" />
```

Mesmo assim, ele compila todos os seus arquivos e sabe qual versão do .NET usar. Pedi ao **MSBuild**, o programa que monta o build, para mostrar tudo o que essa linha traz: saíram 17.836 linhas.

A versão do .NET, neste caso, veio de um segundo arquivo, que vale para todos os projetos da pasta:

```xml
<Project>
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
</Project>
```

Ele se chama `Directory.Build.props`. Esta lição mostra como usá-lo, como perguntar ao MSBuild de onde veio um valor, e duas armadilhas.

## Use Cases

- Ter as mesmas regras em todos os projetos, sem copiar.
- Descobrir por que uma configuração não faz efeito.
- Descobrir por que um arquivo é, ou não é, compilado.

## Deep Dive

Rodei tudo com o SDK 10.0.100.

### Todo `.cs` da pasta é compilado

Você não lista os arquivos. Entram todos os da pasta e das subpastas, menos `bin` e `obj`. Se um arquivo esquecido quebra o build, tire-o da lista:

```xml
<ItemGroup>
  <Compile Remove="old/**" />
</ItemGroup>
```

### Pergunte, não adivinhe

```bash
dotnet msbuild App.csproj -getProperty:TargetFramework -getProperty:Nullable
dotnet msbuild App.csproj -getItem:Compile
dotnet msbuild App.csproj -pp:everything.xml
```

Os dois primeiros dão o valor final e a lista de arquivos, sem compilar. O terceiro escreve tudo em um arquivo, com o lugar de onde veio cada linha.

### Armadilha 1: só vale o arquivo mais próximo

Coloquei um segundo `Directory.Build.props` na pasta `tests`. Ele não se somou ao de cima: ele o **substituiu**. Os testes ficaram sem regras:

```text
TargetFramework: ""     Nullable: ""     TreatWarningsAsErrors: false
```

Para manter os dois, traga o de cima:

```xml
<Project>
  <Import Project="$([MSBuild]::GetPathOfFileAbove('Directory.Build.props', '$(MSBuildThisFileDirectory)../'))" />
  <PropertyGroup><IsTestProject>true</IsTestProject></PropertyGroup>
</Project>
```

### Armadilha 2: a ordem

| Arquivo | É lido |
|---|---|
| `Directory.Build.props` | **Antes** do seu projeto |
| `App.csproj` | No meio |
| `Directory.Build.targets` | **Depois** do seu projeto |

Coloquei a mesma condição nos dois arquivos, "se este projeto é um executável":

| Onde | Funcionou? |
|---|---|
| No `.props` | Não: o projeto ainda não tinha sido lido |
| No `.targets` | Sim |

A regra: **valores padrão no `.props`, e o que depende do projeto no `.targets`**.

Quando o mesmo valor aparece em vários lugares, vence o último. E a linha de comando (`-p:Nome=valor`) vence todos.

### As outras peças

- **`.slnx`**: o formato novo da solution, mais curto e fácil de ler. O `dotnet new sln` ainda criou um `.sln` no SDK 10.0.100, e já cria um `.slnx` no 10.0.405 e no 11.
- **`Directory.Packages.props`**: a mesma ideia, para as [versões dos pacotes](central-package-management-and-package-source-mapping).
- **`-bl`**: o `dotnet build -bl` grava tudo o que o build fez, para abrir no MSBuild Structured Log Viewer.

## Trade-offs

- **O que é invisível surpreende**: quem abre o `.csproj` não vê que as regras vêm de outra pasta. Mantenha um arquivo só, na raiz.
- **O `TreatWarningsAsErrors` mantém o código limpo, e quebra o build ao atualizar**: um SDK novo pode trazer avisos novos.
- **Copiar um projeto para dentro da sua pasta o altera**: ele passa a seguir as suas regras.

## Lab

Neste lab você escreve os arquivos MSBuild que fazem um projeto moderno funcionar. Você recebe a classe `MsBuildFiles` com métodos que lançam `NotImplementedException`, e cada um deve devolver o texto de um arquivo MSBuild. Os testes gravam seu texto numa árvore de pastas descartável e perguntam ao `dotnet msbuild` o que ele avaliou de verdade. A ideia central é ver o MSBuild confirmar (ou contradizer) o que você escreveu, e entender a ordem: `Directory.Build.props` roda antes do corpo do projeto, `Directory.Build.targets` roda depois.

**O cenário**

O problema é configurar vários projetos sem repetir propriedades em cada `.csproj`.

- `src/SdkStyleLab/MsBuildFiles.cs`: os métodos a implementar (`ClassLibraryProject`, `ProjectWithExcludedFile`, `DirectoryBuildProps`, `ProjectOverridingNullable`, `DirectoryBuildTargets`, `NestedDirectoryBuildProps`, `CustomTargetProject`).
- `MsBuildSandbox.cs`: cria a árvore temporária e roda `dotnet msbuild -getProperty:... -getItem:Compile`.
- `MsBuildTests.cs`: um teste por TODO.

Nada é restaurado nem compilado, e não há rede. Os testes só falham se o MSBuild realmente avaliar algo diferente do que o TODO pede.

**O que você vai fazer, passo a passo**

1. **Projeto SDK mínimo (TODO-00).** Em `ClassLibraryProject`, devolva `<Project Sdk="Microsoft.NET.Sdk">` com um `PropertyGroup` só com `TargetFramework` `net10.0`. O SDK cuida do resto, inclusive do glob implícito de `Compile`.
2. **Excluir do glob (TODO-01).** Em `ProjectWithExcludedFile`, acrescente um `ItemGroup` com `Compile Remove="Legacy/**"` para tirar a pasta `Legacy`.
3. **Props compartilhado (TODO-02).** Em `DirectoryBuildProps` (raiz `<Project>` sem `Sdk`), defina `TargetFramework`, `Nullable`, `LangVersion` 14.0 e `TreatWarningsAsErrors`. Em `ProjectOverridingNullable`, sobrescreva `Nullable` para `disable` no corpo: o corpo vem depois do props, então ganha.
4. **Targets enxerga o projeto (TODO-03).** Em `DirectoryBuildTargets`, defina `ProjectKind` como `library` por padrão e `app` quando `OutputType` for `Exe`. Isso só funciona porque o `.targets` é importado depois do corpo do projeto.
5. **Encadear arquivos (TODO-04).** Em `NestedDirectoryBuildProps`, importe o pai com `GetPathOfFileAbove` e só então defina `IsTestProject` como `true`. Sem o import, o arquivo da raiz fica escondido.
6. **Target customizado (TODO-05).** Em `CustomTargetProject`, crie o target `WriteStamp` que usa `WriteLinesToFile` (com `Overwrite="true"`) para gravar `$(AssemblyName)|$(TargetFramework)` em `stamp.txt` dentro de `$(MSBuildProjectDirectory)`.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar por que `Nullable` do projeto vence o do props, por que o `.targets` consegue ler o `OutputType`, e rodar `dotnet msbuild MyProject.csproj -getProperty:Nullable -getItem:Compile` em um projeto seu para ver o mesmo que os testes veem.

**Desafios opcionais**

- **TODO-06:** `ReleaseStrictProject` liga `TreatWarningsAsErrors` só quando `Configuration` é `Release`.
- **TODO-07:** `ExplicitCompileProject` desliga os itens de compilação padrão e lista `Program.cs` à mão.

**Pré-requisitos:** estrutura básica de `.csproj` (`PropertyGroup`, `ItemGroup`), o texto do concept sobre projetos SDK-style e `Directory.Build.props`, e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Cada método começa lançando `NotImplementedException` com um comentário `TODO-NN` dizendo o que o arquivo deve conter, então os testes vermelhos mostram o que falta.

## Documentation Links

- [Customize your build, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/customize-your-build) (doc)
- [.NET project SDKs, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/project-sdk/overview) (doc)
- [MSBuild properties for .NET SDK projects, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/project-sdk/msbuild-props) (doc)
- [Artifacts output layout, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/sdk/artifacts-output) (doc)
- [dotnet new sln and the default templates, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-new-sdk-templates) (doc)
- [MSBuild binary log, MSBuild wiki](https://github.com/dotnet/msbuild/blob/main/documentation/wiki/Binary-Log.md) (doc)
