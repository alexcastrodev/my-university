---
version: 1.1
updatedAt: 2026-12-24
title: "MSBuild: targets e tasks próprias, e binlogs"
summary: "Uma etapa de 2 segundos rodava em todo build. Com dois atributos, foi a zero, até eu apagar um arquivo e ela continuar usando o antigo. Como pôr as suas próprias etapas no build do .NET."
---
## Objective

Você pode pôr as suas próprias etapas no `dotnet build`: gerar um arquivo, juntar recursos, chamar outra ferramenta. Cada etapa é um **target**. A minha juntava arquivos de texto, e levava 2 segundos:

| Build | A etapa rodou? | Tempo total |
|---|---|---|
| Primeiro | Sim | 2,4 s |
| Segundo, sem mudar nada | **Não** | 0,36 s |
| Depois de mudar um arquivo | Sim | 2,4 s |
| Depois de **apagar** um arquivo | **Não** | 0,37 s |

A segunda linha é o que queremos. A última é uma armadilha: o resultado ainda tinha o conteúdo do arquivo apagado.

## Use Cases

- Gerar código antes de compilar.
- Tirar uma etapa lenta que se repete à toa.
- Descobrir por que o build demora.

## Deep Dive

Rodei tudo nos SDKs 10.0.405 e 11.0.101.

### Uma etapa que gera código

Ponha no `Directory.Build.targets`, e ela vale para todos os projetos:

```xml
<Project>
  <Target Name="GenerateBuildInfo" BeforeTargets="CoreCompile"
          Inputs="$(MSBuildProjectFile)" Outputs="$(IntermediateOutputPath)BuildInfo.g.cs">
    <WriteLinesToFile File="$(IntermediateOutputPath)BuildInfo.g.cs" Overwrite="true"
                      Lines="internal static class BuildInfo { public const string Project = &quot;$(MSBuildProjectName)&quot;%3B }" />
    <ItemGroup>
      <Compile Include="$(IntermediateOutputPath)BuildInfo.g.cs" />
      <FileWrites Include="$(IntermediateOutputPath)BuildInfo.g.cs" />
    </ItemGroup>
  </Target>
</Project>
```

Agora o código pode usar `BuildInfo.Project`. Parte por parte:

| Parte | O que faz |
|---|---|
| `BeforeTargets="CoreCompile"` | Roda antes do compilador |
| `Inputs` e `Outputs` | Pula, se o resultado é mais novo que as entradas |
| `<Compile Include>` | Põe o arquivo novo na compilação |
| `<FileWrites>` | O `dotnet clean` também o apaga |
| `%3B` | É o `;`, que tem outro significado aqui |

### A armadilha do arquivo apagado

O MSBuild compara **datas**. Quando você apaga um arquivo, os outros continuam velhos, e ele acha que nada mudou. Se isso importa, não use `Inputs` nessa etapa, ou rode `dotnet clean`.

E se você dá `Inputs` sem `Outputs`, é um erro. Uma etapa sem nenhum dos dois roda sempre.

### Não use o nome de uma etapa que já existe

Criei um target chamado `PrepareForPublish`, que o .NET já tem. O meu foi **ignorado sem nenhum aviso**. Ligando-me a ele, funcionou:

```xml
<Target Name="ShopAfterPublish" AfterTargets="PrepareForPublish">
  <Message Importance="high" Text="ready" />
</Target>
```

Ponha um prefixo seu nos nomes.

### Qual ferramenta usar dentro da etapa

| Precisa de | Use |
|---|---|
| Escrever um arquivo, copiar | Tasks prontas: `WriteLinesToFile`, `Copy` |
| Chamar um programa | `<Exec Command="..." />` |
| Lógica em C# | Uma task em um projeto separado |
| Gerar código a partir das suas classes | Um [source generator](source-generators-and-aot-friendly-code), e não um target |

Se você escreve a sua própria task em C#: no .NET 11, um servidor mantém o MSBuild ligado entre os builds, e ele pode continuar usando a versão antiga da sua task. Enquanto a desenvolve, defina `MSBUILDUSESERVER=0`.

### Para onde foi o tempo?

```bash
dotnet build -clp:PerformanceSummary      # tempo de cada etapa, no terminal
dotnet build -bl                          # grava tudo em msbuild.binlog
```

O segundo arquivo abre no MSBuild Structured Log Viewer. Ele mostra a ordem, os valores e por que cada etapa rodou ou foi pulada.

## Trade-offs

- **Cada etapa é mais uma coisa para manter**: se um script no pipeline resolve, deixe lá.
- **O binlog tem tudo, até segredos**: ele guarda variáveis e comandos. Não o anexe a uma issue pública sem olhar.
- **O `Exec` depende do sistema**: um comando do Linux não roda no Windows.
- **No `Directory.Build.targets`, vale para todos os projetos**: use `Condition` se só um precisa.

## Documentation Links

- [MSBuild targets, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/msbuild-targets) (doc)
- [Build incrementally, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/incremental-builds) (doc)
- [MSBuild batching, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/msbuild-batching) (doc)
- [MSBuild inline tasks, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/msbuild-inline-tasks) (doc)
- [UsingTask element and task factories, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/usingtask-element-msbuild) (doc)
- [Tutorial: create a custom task, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/tutorial-custom-task-code-generation) (doc)
- [MSBuild binary log, MSBuild wiki](https://github.com/dotnet/msbuild/blob/main/documentation/wiki/Binary-Log.md) (doc)
- [MSBuild Server, Microsoft Learn](https://learn.microsoft.com/en-us/visualstudio/msbuild/msbuild-server) (doc)
- [What's new in the SDK and tooling for .NET 11, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/sdk) (doc)
