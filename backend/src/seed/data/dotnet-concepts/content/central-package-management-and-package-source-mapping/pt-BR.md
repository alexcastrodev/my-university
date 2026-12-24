---
version: 1.1
updatedAt: 2026-12-24
title: "Central Package Management e Package Source Mapping"
summary: "Pedi um pacote da minha empresa e recebi outro, da fonte pública, com o mesmo nome. Como deixar todas as versões em um arquivo, e dizer de onde cada pacote pode vir."
---
## Objective

Uma empresa tem um pacote interno, o `Contoso.Internal` 1.0.0. Alguém publica, na fonte pública, um pacote com o **mesmo nome** e a versão 9.9.9. Reproduzi isso com duas pastas locais:

```text
sem proteção:  Contoso.Internal 9.9.9   <- o do estranho
com proteção:  Contoso.Internal 1.0.0
```

Esse ataque se chama **dependency confusion**: o projeto pediu o mais novo (`*`), e o NuGet procurou em todas as fontes.

Esta lição mostra duas configurações que toda solution com vários projetos deveria ter: um arquivo com **todas as versões**, e uma regra de **onde vem cada pacote**.

## Use Cases

- Muitos projetos, cada um com uma versão diferente da mesma biblioteca.
- Corrigir um pacote com falha em um lugar só.
- Usar uma fonte privada junto com o nuget.org.

## Deep Dive

Rodei tudo nos SDKs 10.0.405 e 11.0.101.

### Todas as versões em um arquivo

Crie o `Directory.Packages.props` na raiz do repositório:

```xml
<Project>
  <PropertyGroup>
    <ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally>
  </PropertyGroup>
  <ItemGroup>
    <PackageVersion Include="Serilog" Version="4.2.0" />
    <PackageVersion Include="Serilog.Sinks.Console" Version="6.0.0" />
  </ItemGroup>
</Project>
```

Nos projetos, deixe só o nome:

```xml
<PackageReference Include="Serilog" />
```

Os dois erros mais comuns:

| Erro | O que aconteceu |
|---|---|
| `NU1008` | Um projeto ainda tem `Version`. Tire |
| `NU1010` | O pacote não está no arquivo central. Adicione |

Se um projeto precisa mesmo de outra versão, use `VersionOverride="4.0.0"`. Funciona, e deveria ser raro.

### Corrigindo um pacote que você não pediu

O `Serilog.Sinks.Console` traz junto o `Serilog` 4.0.0. Suponha que essa versão tivesse uma falha. Com mais uma linha no arquivo central:

```xml
<CentralPackageTransitivePinningEnabled>true</CentralPackageTransitivePinningEnabled>
```

A versão central vale também para os pacotes trazidos por outros:

| | Serilog que chegou |
|---|---|
| Sem a linha | 4.0.0 |
| Com a linha | **4.2.0** |

### De onde vem cada pacote

No `nuget.config`:

```xml
<packageSourceMapping>
  <packageSource key="internal">
    <package pattern="Contoso.*" />
  </packageSource>
  <packageSource key="nuget.org">
    <package pattern="*" />
  </packageSource>
</packageSourceMapping>
```

Agora `Contoso.*` só pode vir da fonte interna, e o resto do nuget.org. A regra mais específica vence.

Se um pacote não cabe em nenhuma regra, o erro é o `NU1100`, com o texto `PackageSourceMapping is enabled`.

### Cuidado: os pacotes que você já tem

O NuGet guarda os pacotes baixados em uma pasta na sua máquina. Liguei a regra **depois** de já ter recebido o pacote errado:

| O que fiz | O que ficou |
|---|---|
| `dotnet restore` | Ainda o 9.9.9: "up to date" |
| `dotnet restore --force`, pedindo `*` | 1.0.0 |
| `--force`, com 9.9.9 escrito no projeto | **Ainda o 9.9.9**, da pasta |
| O mesmo, com a pasta vazia | Erro, como deveria |

Ou seja, a regra só é conferida ao **baixar**. Quando ligar, limpe a pasta com `dotnet nuget locals global-packages --clear`. E no pipeline, comece com ela vazia.

## Trade-offs

- **Uma versão para todos**: atualizar é uma linha só, e ela pode quebrar dez projetos ao mesmo tempo.
- **O `VersionOverride` traz a bagunça de volta**: para proibir, use `CentralPackageVersionOverrideEnabled` com `false`.
- **Em uma biblioteca que você publica**, a fixação dos transitivos põe mais dependências no seu pacote. Use em aplicações.
- **Reserve também o seu prefixo no nuget.org**, se puder. Assim ninguém publica com o nome da sua empresa.

## Lab

Neste lab você escreve os arquivos que transformam o tratamento de dependências em política do repositório: um `Directory.Packages.props` que centraliza versões, projetos que referenciam pacotes sem versão e um `nuget.config` com package source mapping. Você recebe as classes `PackageFiles` e `SourceMapping` com métodos que lançam `NotImplementedException`; cada um devolve o texto de um arquivo, e no final você mesmo aplica a regra de resolução do source mapping. A ideia central é ver que a versão deixa de morar no `.csproj` e que cada pacote só pode vir da fonte que o mapeamento autoriza.

**O cenário**

O problema é manter versões consistentes em vários projetos e impedir que um pacote interno seja puxado de um feed público.

- `src/CentralPackageManagementLab/PackageFiles.cs`: gera `Directory.Packages.props`, o `.csproj`, a versão aninhada, o props com `GlobalPackageReference` e (opcional) o de fixação transitiva.
- `src/CentralPackageManagementLab/SourceMapping.cs`: gera o `nuget.config` e aplica a regra de casamento de padrões.

Os arquivos MSBuild são avaliados com `dotnet msbuild <projeto> -getItem:... -getProperty:...`, sem restore e sem rede. O source mapping só é resolvido pelo NuGet no restore e não dá para avaliar offline, então os testes leem o XML e usam o seu `SourceMapping.Resolve`.

**O que você vai fazer, passo a passo**

1. **Ligar o CPM (TODO-00).** Em `DirectoryPackagesProps`, defina `ManagePackageVersionsCentrally` como `true` e declare um `PackageVersion Include Version` por entrada do dicionário.
2. **Referenciar sem versão (TODO-01).** Em `ProjectFile`, gere um projeto `Microsoft.NET.Sdk` `net10.0` com um `PackageReference` por id, sem atributo `Version`. Para os ids em `versionOverrides`, use `VersionOverride`.
3. **Props aninhado (TODO-02).** Em `NestedDirectoryPackagesProps`, importe o arquivo pai com `GetPathOfFileAbove` (o MSBuild só importa o mais próximo) e acrescente os seus `PackageVersion`.
4. **Pacotes globais (TODO-03).** Em `GlobalPackagesProps`, some `GlobalPackageReference` ao que já existe. Esses pacotes chegam a todo projeto como dependência só de build.
5. **Escrever o nuget.config (TODO-04).** Em `NuGetConfig`, comece com `<clear />`, liste `<add key value />` em `packageSources` e gere um `<packageSource key>` com `<package pattern>` para cada mapeamento.
6. **Aplicar a regra (TODO-05).** Em `Resolve`, devolva a fonte permitida para um id: id exato vence prefixo, prefixo mais longo vence o mais curto, `*` é o mais fraco, e sem casamento o resultado é nulo. Ids comparam sem diferenciar maiúsculas.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar por que `Contoso.Core` casa com um id exato antes de `Contoso.Cor*`, e por que o `.csproj` não tem mais nenhuma versão.

**Desafios opcionais**

- **TODO-06:** `TransitivePinningProps` liga `CentralPackageTransitivePinningEnabled`, para fixar também pacotes que só aparecem transitivamente.
- **TODO-07:** `Unmapped` lista os ids sem padrão correspondente. Pense por que, existindo qualquer mapeamento, o restore falha com `NU1100` para eles.

**Pré-requisitos:** `PackageReference` e itens e propriedades básicos do MSBuild, fontes NuGet e `nuget.config`, e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Os testes só precisam do .NET 10 SDK, sem rede. Cada método lança `NotImplementedException` com um comentário `TODO-NN` explicando o texto esperado, então os testes vermelhos são o seu checklist.

## Documentation Links

- [Central Package Management, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/consume-packages/central-package-management) (doc)
- [Package Source Mapping, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/consume-packages/package-source-mapping) (doc)
- [Security best practices for NuGet feeds, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/security-best-practices) (doc)
- [nuget.config file reference, packageSourceMapping, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/reference/nuget-config-file) (doc)
- [NU1507 warning reference, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/reference/errors-and-warnings/nu1507) (doc)
