---
version: 1.2
updatedAt: 2026-12-24
title: "Native AOT e Seus Limites"
summary: "Uma API respondeu em 43 ms no lugar de 244, com menos da metade da memória. O que o Native AOT dá, o que ele proíbe, e o erro que só aparece na primeira requisição."
---
## Objective

Normalmente, o .NET termina de compilar o seu código **enquanto ele roda**. Com Native AOT, tudo é compilado antes, e o resultado é um executável comum, como em C ou Go. Medi uma API pequena, dos dois jeitos:

| | Normal | Native AOT |
|---|---|---|
| Primeira resposta depois de abrir | 244 ms | **43 ms** |
| Memória depois de 200 requisições | 79 MB | **29 MB** |
| Tempo para publicar | **3 s** | 25 s |

Em troca, nada pode ser criado ou descoberto durante a execução. Esta lição mostra o que para de funcionar, e quando vale a pena.

## Use Cases

- Funções na nuvem que ligam e desligam o tempo todo.
- Ferramentas de linha de comando.
- Muitos serviços pequenos na mesma máquina.

## Deep Dive

Medi no Linux arm64, com .NET 10.0.16. No .NET 11, a mesma API também foi mais rápida com AOT (84 contra 231 ms), mas usou mais memória nos dois: 74 e 123 MB. Meça a sua.

### Ligando

```xml
<PublishAot>true</PublishAot>
```

```bash
dotnet publish -r linux-x64
```

Você precisa de um compilador de C na máquina que publica. Sem ele, o erro é `Platform linker ('clang' or 'gcc') not found`. No Linux: `apt install clang zlib1g-dev`.

E publique **no mesmo sistema** em que ele vai rodar. Do Windows você não gera um para Linux: use um contêiner.

### O que para de funcionar

Rodei o mesmo código nos dois:

| Código | Normal | Native AOT |
|---|---|---|
| Criar código ao rodar (`Reflection.Emit`) | Funciona | `PlatformNotSupportedException` |
| `dynamic` | Funciona | `ArgumentNullException`, um erro confuso |
| `List<T>` de uma `struct` escolhida ao rodar | Funciona | `NotSupportedException` |
| Carregar uma `.dll` ao rodar | Funciona | Não funciona |
| `expression.Compile()` | 21 ms | Funciona, **20 vezes mais devagar**: 443 ms |

Para quase tudo, o compilador avisa antes, com `IL3050` e `IL2026`. Cada aviso é um possível erro em produção. Faça-os parar o build:

```xml
<TreatWarningsAsErrors>true</TreatWarningsAsErrors>
```

A última linha não dá erro nem aviso ao rodar. Bibliotecas que dependem dela só ficam lentas.

### O erro sem aviso

Em uma API, o JSON precisa de uma lista dos tipos que vai usar:

```csharp
[JsonSerializable(typeof(Todo[]))]
partial class AppJson : JsonSerializerContext;

builder.Services.ConfigureHttpJsonOptions(o =>
    o.SerializerOptions.TypeInfoResolverChain.Insert(0, AppJson.Default));
```

Tirei a última linha. Ele publicou **sem nenhum aviso**, abriu, e a primeira requisição deu 500:

```text
NotSupportedException: JsonTypeInfo metadata for type 'Todo[]' was not provided
```

Então, teste o programa publicado, chamando todas as rotas.

### O que funciona no ASP.NET Core?

| Funciona | Não funciona |
|---|---|
| Minimal APIs, gRPC | Controllers (MVC) |
| JWT, CORS, health checks | Blazor Server |
| Cache, rate limiting | Sessões |

O **EF Core** ainda é experimental com AOT, inclusive na versão 11, e a Microsoft não o recomenda em produção. Use SQL direto, ou uma biblioteca que gera código ao compilar.

Comece pelo modelo pronto: `dotnet new webapiaot`.

## Trade-offs

- **Abrir rápido só importa se ele abre muitas vezes**: para um servidor que fica ligado por semanas, 200 ms não mudam nada.
- **O normal aprende enquanto roda**, e otimiza o que é mais usado. O AOT não. Em código que roda por horas, meça os dois.
- **Menos bibliotecas**: confira as que você usa antes de começar, e não no fim.
- **Guarde o arquivo de depuração** (`.dbg` ou `.pdb`) de cada versão. Sem ele, um relatório de erro não tem nomes.

## Lab

Neste lab você vê o que o Native AOT exige do seu código sem nunca rodar o compilador nativo. Você recebe a estrutura pronta e `Snippets.cs` com trechos de código já escritos, alguns deliberadamente hostis ao AOT. Em `AotFiles`, os métodos lançam `NotImplementedException` e devolvem texto: arquivos de projeto e pequenos arquivos C#. A ideia central é prever qual aviso (`IL2026` ou `IL3050`) cada trecho arriscado gera, trocar o código arriscado por código seguro para AOT e perceber que o analisador é a ferramenta do dia a dia, enquanto o publish real fica como acompanhamento manual.

**O cenário**

O problema é descobrir, em tempo de build, o que quebraria num binário nativo.

- `AotFiles.cs`: os métodos a implementar (projetos e trechos de C#).
- `Snippets.cs` (dado): `MakeGenericType`, `LoadFrom`, `JsonReflection` (hostis ao AOT), `SlowFactory` (anotada com `[RequiresDynamicCode]`) e `Clean` (sem problema).
- `AotTests.cs` e `AotSandbox.cs`: gravam seu texto numa pasta descartável e usam o .NET CLI de duas formas: `dotnet msbuild -getProperty` para avaliar um projeto e `dotnet build` de uma biblioteca com os analisadores ligados, lendo os avisos.

Os testes recusam construir qualquer projeto com `PublishAot`, porque o publish nativo baixaria o ILCompiler e exigiria toolchain nativa.

**O que você vai fazer, passo a passo**

1. **Projeto com PublishAot (TODO-00).** Em `PublishAotProject`, escreva um console `net10.0` com `OutputType` `Exe` e `PublishAot` verdadeiro. Os testes só avaliam: os três analisadores e `PublishTrimmed` devem seguir dele, e `InvariantGlobalization` não.
2. **Biblioteca compatível (TODO-01).** Em `AotCompatibleLibrary`, use `IsAotCompatible` em vez de `PublishAot`: analisadores ligados, sem publicar nada.
3. **Prever os avisos (TODO-02).** Em `WarningIdsForMakeGenericType`, `WarningIdsForLoadFrom` e `WarningIdsForJsonReflection`, devolva os ids que você espera. O teste constrói os três trechos e compara com a saída real.
4. **JSON seguro (TODO-03).** Em `JsonSourceGeneratedSnippet`, escreva um `record Todo`, um `TodoJsonContext` com `[JsonSerializable]` e um `TodoJson` com `ToJson` e `FromJson` usando `TodoJsonContext.Default.Todo`. Sem avisos, e a biblioteca compilada precisa fazer o round-trip.
5. **Genéricos que o compilador vê (TODO-04).** Em `GenericFactorySnippet`, troque `MakeGenericType` e `Array.CreateInstance` por `List<T> Create<T>()` e `T[] NewArray<T>(int)`.
6. **Ser honesto sobre código dinâmico (TODO-05).** Em `DynamicCodeWrapperSnippet`, mantenha o `MakeGenericType` num método com `[RequiresDynamicCode]`. O aviso some do corpo e aparece no chamador que não repete a anotação.

**Como saber que terminou**

`dotnet test` fica verde (cerca de 15 a 30 segundos, sem rede). Você deve conseguir explicar por que o aviso "se mudou" para os chamadores no TODO-05 e por que um analisador limpo não garante que o binário publicado funciona (uma classe de contexto JSON esquecida passa sem aviso).

**Desafios opcionais**

- **TODO-06:** `StrictAotLibrary` transforma `IL2026` e `IL3050` em erros com `WarningsAsErrors`.
- **TODO-07:** `GuardedFactorySnippet` chama um método `[RequiresDynamicCode]` só dentro de `if (RuntimeFeature.IsDynamicCodeSupported)`, uma guarda que o analisador entende.

**Pré-requisitos:** o texto do concept sobre Native AOT, estrutura básica de `.csproj` e de uma biblioteca sem NuGet, e o .NET 10 SDK (10.0.100).

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Os métodos em `src/NativeAotLab/AotFiles.cs` começam lançando `NotImplementedException` com um comentário `TODO-NN`, então os testes vermelhos são o seu checklist. Para ver os analisadores no seu código, use `dotnet build -p:IsAotCompatible=true`.

## Documentation Links

- [Native AOT deployment overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/) (doc)
- [Introduction to AOT warnings, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/fixing-warnings) (doc)
- [Native AOT cross-compilation, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/cross-compile) (doc)
- [ASP.NET Core support for Native AOT, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/native-aot) (doc)
- [NativeAOT Support and Precompiled Queries (Experimental), EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/nativeaot-and-precompiled-queries) (doc)
- [System.Text.Json source generation, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/serialization/system-text-json/source-generation) (doc)
