---
version: 1.1
updatedAt: 2026-12-24
title: "Empacotando e publicando uma biblioteca NuGet"
summary: "Renomeei um método, e a criação do pacote recusou: quem usava o antigo ia quebrar. Como criar, testar e publicar um pacote NuGet sem surpreender quem depende dele."
---
## Objective

Publiquei a versão 1.0.0 de uma biblioteca, e renomeei `Hello` para `Hi` na versão 1.1.0. Ao criar o pacote:

```text
error CP0002: Member 'string Contoso.Greeter.Hello(string)' exists on [Baseline]
lib/net10.0/lib.dll but not on lib/net10.0/lib.dll
```

Ele descobriu, sozinho, que quem usava o `Hello` ia quebrar. Isso se liga com duas linhas, e mostro abaixo.

Um pacote NuGet é um zip com a sua `.dll` e uma ficha de identificação. Esta lição mostra como criar um, testar na sua máquina, e publicar.

## Use Cases

- Compartilhar código entre vários serviços da empresa.
- Publicar uma biblioteca de código aberto.
- Evitar que uma atualização quebre quem já usa.

## Deep Dive

Rodei tudo nos SDKs 10.0.405 e 11.0.101. Não publiquei no nuget.org: essa parte vem da documentação.

### Criando o pacote

Tudo fica no `.csproj`:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <PackageId>Contoso.Greeter</PackageId>
    <Version>1.0.0</Version>
    <Authors>Contoso</Authors>
    <Description>Greets people.</Description>
    <PackageLicenseExpression>MIT</PackageLicenseExpression>
    <PackageReadmeFile>README.md</PackageReadmeFile>
    <GenerateDocumentationFile>true</GenerateDocumentationFile>
    <IncludeSymbols>true</IncludeSymbols>
    <SymbolPackageFormat>snupkg</SymbolPackageFormat>
  </PropertyGroup>
  <ItemGroup>
    <None Include="README.md" Pack="true" PackagePath="/" />
  </ItemGroup>
</Project>
```

```bash
dotnet pack -o feed
```

Nascem dois arquivos: o `.nupkg`, com o código, e o `.snupkg`, com as informações para depurar.

Atenção ao `README.md`: ele precisa da propriedade **e** da linha `None`. Sem a segunda, o erro é o `NU5039`.

Em projetos que não são pacotes, como os testes, use `<IsPackable>false</IsPackable>`.

### Qual número usar

| O que mudou | Exemplo |
|---|---|
| Corrigi uma falha | 1.0.0 para 1.0.**1** |
| Acrescentei algo, sem quebrar | 1.0.0 para 1.**1**.0 |
| Tirei ou renomeei algo | 1.0.0 para **2**.0.0 |
| Ainda é um teste | 2.0.0-**beta.1** |

Para versões de teste no pipeline, escreva `VersionPrefix` no lugar de `Version`:

```bash
dotnet pack --version-suffix rc.1
```

| No projeto | Pacote criado |
|---|---|
| `<VersionPrefix>1.2.0</VersionPrefix>` | 1.2.0-rc.1 |
| `<Version>1.0.0</Version>` | 1.0.0: o sufixo foi **ignorado** |

### Descobrindo o que quebra

```xml
<EnablePackageValidation>true</EnablePackageValidation>
<PackageValidationBaselineVersion>1.0.0</PackageValidationBaselineVersion>
```

Ele compara com a versão publicada, e dá o erro do começo da lição. Se você quer quebrar de propósito, suba o primeiro número e mude a versão de comparação.

### Teste o pacote, e não o projeto

Um projeto que compila pode gerar um pacote incompleto. Crie outro projeto, que só conhece a pasta `feed`:

```xml
<configuration>
  <packageSources>
    <clear />
    <add key="local" value="./feed" />
  </packageSources>
</configuration>
```

```bash
dotnet package add Contoso.Greeter
```

Duas surpresas:

- Se você criar a mesma versão de novo, o projeto vai continuar com a antiga, guardada na máquina. Suba o número a cada tentativa.
- Use, no projeto de teste, o mesmo .NET do seu SDK. No SDK 11, um projeto `net10.0` deu `NU1101`, porque precisava de uma parte do .NET 10 que está no nuget.org. Com `net11.0`, funcionou.

### Publicando

```bash
dotnet nuget push feed/Contoso.Greeter.1.0.0.nupkg --source https://api.nuget.org/v3/index.json --api-key $KEY
```

- A chave deve ser só para enviar, só para o seu pacote, e com data de validade. No GitHub Actions, você nem precisa de uma: veja [a lição do pipeline](ci-cd-for-dotnet-github-actions-sbom-sourcelink-and-signing).
- No nuget.org, uma versão publicada **não muda e não pode ser apagada**, só escondida.
- Uma pasta aceita enviar a mesma versão duas vezes, sem nenhum aviso. Não se acostume.

## Trade-offs

- **Um pacote é uma promessa**: antes de criar um, veja se um projeto no mesmo repositório não resolve.
- **Um erro em uma versão só se corrige com outra versão**: teste antes de publicar.
- **Tudo que é `public` vira contrato**: deixe `internal` o que ninguém precisa usar.
- **Muitas versões de teste poluem a fonte**: ponha uma regra para apagar as velhas, na fonte privada.

## Lab

Neste lab você transforma uma biblioteca em pacote NuGet editando só o arquivo de projeto. Você recebe a classe `PackagingFiles` com métodos que lançam `NotImplementedException`, e cada um deve devolver o texto de um `.csproj` (e de um arquivo props). Os testes rodam `dotnet pack`, abrem o `.nupkg` como zip e conferem o `.nuspec` e a lista de arquivos. A ideia central é ver que um pacote é só um zip com um manifesto, e que cada decisão de metadado, versão, `lib/`, `buildTransitive/` ou dependência aparece de forma visível dentro dele.

**O cenário**

O problema é empacotar uma biblioteca `Contoso.Greeter` com tudo o que um consumidor espera, sem sair do `.csproj`.

- `src/PackagingLab/PackagingFiles.cs`: os métodos a implementar. `ReadmeMarkdown` e `CoreProject()` (uma segunda biblioteca, `Contoso.Core` 2.0.0, usada no TODO-05) já vêm prontos.
- `PackagingTests.cs` e `PackSandbox.cs`: gravam seu texto numa pasta descartável, rodam `dotnet pack -c Release -o out` e inspecionam o zip.

Tudo é offline: os projetos não têm `PackageReference`, nada é enviado a nenhum feed e os alvos são `net10.0` e `netstandard2.1`, cobertos pelos reference packs do SDK. Repare que `PackageId` e `AssemblyName` são diferentes de propósito: um nomeia o pacote, o outro nomeia a DLL dentro dele.

**O que você vai fazer, passo a passo**

1. **Metadados e versão (TODO-00).** Em `LibraryProject`, preencha id, autores, descrição, licença, URLs, tags e repositório, e monte `1.2.3-beta.4` com `VersionPrefix` e `VersionSuffix` (não use `Version`). O `PackageId` deve ser `Contoso.Greeter` e o `AssemblyName` `Greeter`.
2. **Readme e símbolos (TODO-01).** Em `LibraryProjectWithReadmeAndSymbols`, declare o readme duas vezes (a propriedade `PackageReadmeFile` mais um item `None` com `Pack="true"`) e peça um `.snupkg` com `IncludeSymbols` e `SymbolPackageFormat`.
3. **Não empacotar (TODO-02).** Em `NotPackableProject`, use `IsPackable` falso e confirme que não sai pacote nenhum.
4. **Vários frameworks (TODO-03).** Em `MultiTargetProject`, use `TargetFrameworks` (plural, com ponto e vírgula) para `net10.0` e `netstandard2.1` e veja duas pastas em `lib/`.
5. **buildTransitive (TODO-04).** Escreva `BuildTransitiveProps` (um `<Project>` sem `Sdk` que define `GreeterEnabled`) e `ProjectWithBuildTransitive`, que empacota o arquivo com `Pack="true"` e `PackagePath` para ele cair em `buildTransitive\Contoso.Greeter.props`.
6. **Dependência, não DLL embutida (TODO-05).** Em `DependentProject`, referencie `Contoso.Core` por `ProjectReference`. No `.nuspec` ele deve virar uma dependência e `Contoso.Core.dll` não pode ser copiada para `lib/`.

**Como saber que terminou**

`dotnet test` fica verde (leva de 20 a 40 segundos, um `dotnet pack` por teste). Você deve conseguir explicar o que há dentro do seu pacote olhando `unzip -l out/*.nupkg` e `unzip -p out/*.nupkg '*.nuspec'`.

**Desafios opcionais**

- **TODO-06:** `ReproducibleProject` liga `Deterministic`, `ContinuousIntegrationBuild`, `PublishRepositoryUrl` e `EmbedUntrackedSources`.
- **TODO-07:** `PackOnBuildProject` usa `GeneratePackageOnBuild` para que um `dotnet build` também gere o `.nupkg`.

**Pré-requisitos:** estrutura básica de `.csproj` (`PropertyGroup`, `ItemGroup`), o texto do concept sobre empacotar e publicar uma biblioteca NuGet, e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Cada método começa lançando `NotImplementedException` com um comentário `TODO-NN` dizendo o que o arquivo precisa conter, então os testes vermelhos mostram o que falta. Publicar de verdade (`dotnet nuget push`) é um acompanhamento manual e nunca faz parte dos testes.

## Documentation Links

- [dotnet pack command](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-pack)
- [NuGet pack and restore as MSBuild targets](https://learn.microsoft.com/en-us/nuget/reference/msbuild-targets)
- [NuGet package versioning](https://learn.microsoft.com/en-us/nuget/concepts/package-versioning)
- [Package validation overview](https://learn.microsoft.com/en-us/dotnet/fundamentals/apicompat/package-validation/overview)
- [Publish NuGet packages](https://learn.microsoft.com/en-us/nuget/nuget-org/publish-a-package)
- [Signing NuGet packages](https://learn.microsoft.com/en-us/nuget/create-packages/sign-a-package)
