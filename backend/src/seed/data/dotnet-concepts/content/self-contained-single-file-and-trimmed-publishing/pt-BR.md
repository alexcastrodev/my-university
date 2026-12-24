---
version: 1.1
updatedAt: 2026-12-24
title: "Publicação Self-Contained, Single-File e com Trimming"
summary: "O programa foi de 87 MB para 20 MB, e passou a levar quase o dobro do tempo para abrir. Os jeitos de publicar uma aplicação .NET, quanto cada um pesa, e o que pode parar de funcionar."
---
## Objective

O `dotnet publish` pode entregar o seu programa de vários jeitos. Publiquei o mesmo programa pequeno, que só imprime um JSON, de sete:

| Como | Arquivos | Tamanho | Abre e fecha em |
|---|---|---|---|
| Padrão (precisa do .NET na máquina) | 5 | 0,8 MB | 71 ms |
| Padrão + ReadyToRun | 5 | 2,1 MB | 65 ms |
| Com o .NET junto | 192 | 87 MB | 65 ms |
| ... em um arquivo só | **1** | 80 MB | 68 ms |
| ... comprimido | 1 | 37 MB | **168 ms** |
| ... cortado (trimmed) | 1 | **20 MB** | 119 ms |
| ... cortado + ReadyToRun | 1 | 46 MB | **39 ms** |

O menor não é o mais rápido. Esta lição mostra o que cada opção faz, e qual escolher.

## Use Cases

- Entregar uma ferramenta a quem não tem o .NET instalado.
- Diminuir uma imagem de contêiner.
- Fazer um programa abrir mais rápido.

## Deep Dive

Medi no Linux arm64, SDK 10.0.405, com a mediana de 15 execuções. O SDK 11.0.101 deu a mesma ordem.

### Qual escolher?

| O seu caso | Use |
|---|---|
| Um servidor ou um contêiner com .NET | O padrão |
| Uma ferramenta para a máquina dos outros | Um arquivo só, com o .NET junto |
| Abrir rápido importa muito | Cortado + ReadyToRun, ou [Native AOT](native-aot-and-its-limits) |

### Com ou sem o .NET junto

```bash
dotnet publish                                # precisa do .NET instalado
dotnet publish -r linux-x64 --self-contained  # leva o .NET com ele
```

O segundo funciona em uma máquina sem .NET, mas só naquele sistema: `linux-x64`, `win-x64`, `osx-arm64`.

E há um detalhe importante de **segurança**. Quando sai uma correção do .NET, quem usa o instalado atualiza a máquina e pronto. Se o .NET vai junto com o seu programa, **você** precisa publicar de novo.

### Um arquivo só

```bash
dotnet publish -r linux-x64 --self-contained -p:PublishSingleFile=true
```

Cuidado com código que procura a própria pasta:

```csharp
typeof(Program).Assembly.Location   // "" em um arquivo só
AppContext.BaseDirectory            // funciona sempre
```

O compilador avisa com `IL3000`. Bibliotecas em C ou C++, como a do SQLite, ficam **fora** do arquivo.

### Cortando o que não é usado

O `-p:PublishTrimmed=true` tira as partes do .NET que o seu programa não chama. Para descobrir isso, ele lê o código. Se você escolhe uma classe por **texto**, ele não vê:

```csharp
var type = Type.GetType(args[0]);              // o nome só chega ao rodar
JsonSerializer.Serialize(new Invoice(10m));    // procura as propriedades ao rodar
```

| | Normal | Cortado |
|---|---|---|
| `Type.GetType("Other")` | Encontra | **`null`** |
| `JsonSerializer.Serialize(...)` | `{"Total":10}` | **`InvalidOperationException`** |

A boa notícia: ele tinha avisado dos dois ao publicar, com `IL2057` e `IL2026`. Então, faça esses avisos virarem erros:

```xml
<PublishTrimmed>true</PublishTrimmed>
<TreatWarningsAsErrors>true</TreatWarningsAsErrors>
```

Para o JSON, a solução é [gerar o código ao compilar](source-generators-and-aot-friendly-code).

### Por que o menor abriu mais devagar?

As bibliotecas do .NET vêm com código já pronto para o processador. O corte tira isso, e ele precisa ser preparado ao abrir. O `-p:PublishReadyToRun=true` põe de volta: foi de 119 para 39 ms, com o dobro do tamanho.

## Trade-offs

- **O padrão é o melhor para servidores**: pequeno, e recebe as correções da máquina ou da imagem base.
- **Comprimir troca disco por tempo**: abriu 2,5 vezes mais devagar. Serve para ferramentas que abrem raramente.
- **Cortar exige testar o programa publicado**, e não o do `dotnet run`. Os erros só aparecem no primeiro.
- **Bibliotecas antigas podem não aceitar o corte**: se aparecer o aviso `IL2104`, ele vem de um pacote, e não do seu código.

## Lab

Neste lab você descreve em MSBuild as chaves de publicação (dependente de framework, self-contained com `RuntimeIdentifier`, single file, trimming, feature switches, ReadyToRun) e vê os analisadores de trim e de single-file apontarem o código que quebraria num app publicado, para depois corrigi-lo. Você recebe a estrutura pronta, com `ProjectFiles` e `AnalyzerFiles` lançando `NotImplementedException`, e o seu trabalho é devolver o texto de `.csproj` e de um pequeno programa C#. A ideia central é sentir que publicar é uma decisão de projeto que o SDK infere em parte (por exemplo, `PublishSingleFile` liga o analisador sozinho), e que o código com reflection só mostra o problema depois de publicado.

**O cenário**

O problema é publicar um executável enxuto sem quebrar o que depende de reflection.

- `ProjectFiles.cs`: métodos que devolvem `.csproj` (`FrameworkDependentProject`, `SelfContainedSingleFileProject`, `TrimmedProject`, `SlimRuntimeProject`).
- `AnalyzerFiles.cs`: `AnalyzerProject` (projeto com os analisadores ligados) e `FixedProgram` (a versão corrigida do programa).
- `SampleCode.cs`: o `RiskyProgram`, que já vem pronto e tem quatro problemas clássicos: tipo escolhido por string (IL2057), reflection sobre um `Type` sem anotação (IL2070), JSON por reflection (IL2026) e `Assembly.Location` (IL3000).

Este lab não roda `dotnet publish`: isso baixaria runtime packs de dezenas de MB. Os testes avaliam o projeto com `dotnet msbuild -getProperty` e rodam `dotnet build` de um projeto dependente de framework, em que os analisadores já emitem os mesmos avisos `IL`. Tudo offline.

**O que você vai fazer, passo a passo**

1. **Dependente de framework (TODO-00).** Em `FrameworkDependentProject`, faça um console `net10.0` sem RID, com `SelfContained` e `UseAppHost` falsos. O teste passa um RID só na linha de comando para provar que ele não implica self-contained.
2. **Self-contained e single file (TODO-01).** Em `SelfContainedSingleFileProject`, defina o RID, `SelfContained`, `PublishSingleFile` e `IncludeNativeLibrariesForSelfExtract`. Não escreva a propriedade do analisador: `PublishSingleFile` já liga `EnableSingleFileAnalyzer`.
3. **Trimming (TODO-02).** Em `TrimmedProject`, ligue `PublishTrimmed`, defina `TrimMode` e crie um `TrimmerRootAssembly` por assembly que o ILLink nunca deve cortar.
4. **Runtime enxuto (TODO-03).** Em `SlimRuntimeProject`, desligue o que o app não usa (`InvariantGlobalization`, `EventSourceSupport`, `UseSystemResourceKeys`), religue `Http3Support` (o trimming o desliga no .NET 10) e use `TrimmerSingleWarn` falso para ver todos os avisos.
5. **Ver os avisos (TODO-04).** Em `AnalyzerProject`, ligue os analisadores de trim e de single-file (via `PublishTrimmed` e `PublishSingleFile` ou direto) para que o build de `RiskyProgram` emita IL2026, IL2057, IL2070 e IL3000.
6. **Corrigir o código (TODO-05).** Em `FixedProgram`, troque `Type.GetType` por `typeof(Plugin)`, anote o parâmetro com `[DynamicallyAccessedMembers]`, use um `JsonSerializerContext` gerado por source generator e troque `Assembly.Location` por `AppContext.BaseDirectory`. O programa deve imprimir as mesmas quatro linhas, sem nenhum aviso IL. Este passo depende do TODO-04.

**Como saber que terminou**

`dotnet test` fica verde (leva uns 4 a 10 segundos). Você deve conseguir explicar qual aviso vem de qual linha do `RiskyProgram` e por que a versão corrigida continua funcionando depois do trimming.

**Desafios opcionais**

- **TODO-06:** `ReadyToRunCompressedProject` combina `PublishReadyToRun` e `EnableCompressionInSingleFile`.
- **TODO-07:** `StrictAnalyzerProject` põe IL2026, IL2057 e IL2070 em `WarningsAsErrors`, de modo que o build falhe em vez de avisar.

**Pré-requisitos:** o texto do concept sobre publicação self-contained, single-file e trimmed, estrutura básica de `.csproj` (`PropertyGroup`, `ItemGroup`) e o .NET 10 SDK (10.0.100).

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Enquanto um TODO não for implementado, o teste dele falha com `NotImplementedException`. Depois, como acompanhamento manual (precisa de rede na primeira vez), rode `dotnet publish -c Release -r linux-x64 --self-contained -p:PublishSingleFile=true -p:PublishTrimmed=true` num projeto de console e compare o tamanho das saídas.

## Documentation Links

- [.NET application publishing overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/) (doc)
- [Create a single file for application deployment, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/single-file/overview) (doc)
- [Trim self-contained applications, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/trimming/trim-self-contained) (doc)
- [Trimming options, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/trimming/trimming-options) (doc)
- [Fixing trim warnings, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/trimming/fixing-warnings) (doc)
- [ReadyToRun deployment overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/ready-to-run) (doc)
- [HTTP/3 disabled by default with PublishTrimmed (.NET 10 breaking change), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/compatibility/networking/10.0/http3-disabled-with-publishtrimmed) (doc)
- [.NET RID catalog, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/rid-catalog) (doc)
