---
version: 1.1
updatedAt: 2026-12-24
title: "NuGet: Restore, Versões e Resolução de Dependências"
summary: "Pedi a versão 4.0 e recebi a 4.0.0, embora existisse a 4.4.2. Como o NuGet escolhe a versão de cada pacote, como resolver o erro NU1605, e como ter as mesmas versões no servidor."
---
## Objective

Quando você escreve `Version="4.0"`, o que chega? Testei com o Serilog, cuja versão mais nova era a 4.4.2:

| Você escreve | Significado | Chegou |
|---|---|---|
| `4.0` | 4.0 **ou maior** | 4.0.0 |
| `[4.0.0]` | Exatamente esta | 4.0.0 |
| `4.0.*` | A última 4.0 | 4.0.2 |
| `4.*` | A última 4 | 4.4.2 |

A primeira linha surpreende: ela aceita mais novas, mas pega a **menor** que serve. Então, as correções não chegam sozinhas.

Esta lição mostra como o NuGet decide, como resolver conflitos, e como garantir os mesmos pacotes em todo build.

## Use Cases

- Resolver um erro `NU1605`.
- Descobrir quem trouxe um pacote que você não pediu.
- Ter builds iguais na sua máquina e no pipeline.

## Deep Dive

Rodei tudo nos SDKs 10.0.405 e 11.0.101.

### Dois pacotes pedem o mesmo

```text
seu projeto
 ├─ Serilog.Sinks.Console 6.0.0  ->  pede Serilog 4.0.0 ou maior
 └─ Serilog 4.2.0                ->  você pediu
```

As regras:

1. **O que você pediu diretamente vence.** Aqui, a 4.2.0.
2. Se você não pediu, vale a menor versão que serve para todos.

### O erro `NU1605`

Pedi um Serilog antigo, o 3.1.1, junto com o pacote acima:

```text
error NU1605: Detected package downgrade: Serilog from 4.0.0 to 3.1.1.
  n -> Serilog.Sinks.Console 6.0.0 -> Serilog (>= 4.0.0)
  n -> Serilog (>= 3.1.1)
```

Lendo: um pacote precisa da 4.0.0, e você está forçando uma menor. A solução certa é **subir** a sua, ou tirar a linha. Não silencie o erro: o outro pacote foi feito para uma versão mais nova, e pode quebrar ao rodar.

### Quem trouxe este pacote?

```bash
dotnet nuget why Shop.csproj Serilog
```

```text
└── Serilog.Sinks.Console (v6.0.0)
    └── Serilog (v4.0.0)
```

É a primeira coisa a fazer quando um aviso de segurança fala de um pacote que você nunca viu.

### Sempre as mesmas versões

Com `4.0.*`, o build de amanhã pode ser diferente do de hoje. Para congelar tudo:

```xml
<RestorePackagesWithLockFile>true</RestorePackagesWithLockFile>
```

Isso cria o `packages.lock.json`, com a versão exata e a assinatura de cada pacote. Faça commit dele, e no pipeline use:

```bash
dotnet restore --locked-mode
```

Se alguém mudou uma versão e esqueceu de atualizar o arquivo, ele para com `NU1004`.

### Falhas conhecidas

Ao restaurar, o NuGet avisa:

```text
warning NU1903: Package 'Newtonsoft.Json' 12.0.1 has a known high severity vulnerability
```

Desde o .NET 10, ele também olha os pacotes dos seus pacotes. Se a falha está em um desses, atualize primeiro o que o traz.

## Trade-offs

- **Versões fixas são previsíveis, e envelhecem**: use o Dependabot ou o Renovate para propor as atualizações.
- **O arquivo de lock causa conflitos no Git**: quando acontecer, resolva o `.csproj` e rode `dotnet restore` de novo.
- **Pedir um pacote direto só para corrigir uma falha** funciona, mas escreva um comentário. Senão, ninguém sabe quando ele pode sair.
- **Em muitos projetos, deixe as versões em um lugar só**: veja o [gerenciamento central](central-package-management-and-package-source-mapping).

## Lab

Neste lab você constrói um resolvedor de dependências minúsculo sobre um feed de pacotes em memória, para ver as regras do restore do NuGet virarem código. Você recebe `Feed` e `Dep` prontos, mais `Pick` e `Run` já escritos que chamam as suas funções. O seu trabalho é implementar `VersionRules` e `Resolver`. A ideia central é sentir que `Version="1.2"` não significa "exatamente 1.2" nem "o mais novo", e sim "a menor versão disponível que satisfaz", e que a requisição mais próxima da raiz decide cada pacote. Sem rede, sem restore de verdade.

**O cenário**

O problema é decidir qual versão de cada pacote entra no grafo e explicar os avisos que você conhece como `NU1605` e `NU1107`.

- `Feed.cs`: `Feed` guarda id, versão e dependências em memória, e `Dep` é uma aresta com a faixa escrita como num projeto (`"1.0"`, `"[1.0]"`, `"1.*"`). Já está completo.
- `VersionRules.cs`: `Compare` e `Satisfies`, as regras de ordem e de notação de faixas.
- `Resolver.cs`: `PickLowest`, `PickFloating`, `PickForGroup`, `Resolve` e `Diagnose`. `Pick` e `Run` já chamam essas funções.

O lab usa o pacote `NuGet.Versioning` 6.12.1 (`NuGetVersion`, `VersionRange`, `VersionComparer`). Os testes montam feeds pequenos em código e conferem versões resolvidas e as mensagens exatas dos diagnósticos. Nada depende de tempo, rede ou disco.

**O que você vai fazer, passo a passo**

1. **Ordem e faixas (TODO-00).** Em `Compare`, compare com `VersionComparer.Default` e devolva só o sinal (`1.0.0-beta.2 < 1.0.0`, `1.0 == 1.0.0`, metadados de build ignorados). Em `Satisfies`, use `VersionRange.Parse(...).Satisfies(...)` e perceba que `1.0` significa `>= 1.0`.
2. **Menor versão aplicável (TODO-01).** Em `PickLowest`, filtre os candidatos que satisfazem a faixa e devolva o menor, ou nulo.
3. **Faixas flutuantes (TODO-02).** Em `PickFloating`, `1.*` pega a maior versão compatível e ignora pré-lançamentos. `VersionRange.FindBestMatch` já faz isso.
4. **Primos (TODO-03).** Em `PickForGroup`, vários ramos pedem o mesmo pacote na mesma profundidade: ganha a menor versão que satisfaz todas as faixas, ou nulo.
5. **O mais próximo vence (TODO-04).** Em `Resolve`, ande no grafo em largura a partir das raízes. O primeiro nível que pede um id decide, pedidos mais fundos são ignorados, e uma referência direta vence uma transitiva. Se o grupo for insatisfazível, caia para `Pick` com a primeira faixa.
6. **Diagnósticos (TODO-05).** Em `Diagnose`, confira cada aresta contra o resolvido e produza `NU1101`, `NU1102`, `NU1605` (a referência direta ganhou com versão menor) e `NU1107` (conflito), na ordem por id e com versões em `ToNormalizedString()`.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar por que o `NU1605` some quando você sobe a referência direta, e por que um pedido mais fundo no grafo não muda a escolha.

**Desafios opcionais**

- **TODO-06:** `Why` devolve o caminho mais curto de uma raiz até um pacote transitivo, como o `dotnet nuget why`.
- **TODO-07:** `CheckLocked` compara um lock file com uma resolução nova e devolve `NU1004` se divergirem, a ideia do `--locked-mode`.

**Pré-requisitos:** C# básico e LINQ, a ideia de `PackageReference`, dependências transitivas e `obj/project.assets.json`, e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Os métodos começam lançando `NotImplementedException` e cada TODO está descrito em comentário dentro deles, então os testes vermelhos mostram o que falta.

## Documentation Links

- [NuGet package dependency resolution, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/dependency-resolution) (doc)
- [NuGet package version reference, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/package-versioning) (doc)
- [Auditing package dependencies for security vulnerabilities, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/auditing-packages) (doc)
- [Package references in project files, locking dependencies, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/consume-packages/package-references-in-project-files) (doc)
- [Rewriting NuGet Restore in .NET 9, .NET Blog](https://devblogs.microsoft.com/dotnet/rewriting-nuget-restore-in-dotnet-9/) (doc)
