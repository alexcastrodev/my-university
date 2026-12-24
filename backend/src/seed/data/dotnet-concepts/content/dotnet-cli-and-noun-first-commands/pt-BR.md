---
version: 1.3
updatedAt: 2026-12-24
title: "A CLI do dotnet e os Comandos Noun-First"
summary: "Um comando atualizou um pacote da versão 2 para a 3 sem perguntar. Os comandos do dotnet que você usa todo dia, a nova ordem das palavras, e os cuidados no pipeline."
---
## Objective

Quase tudo no .NET é feito com um programa só, o `dotnet`. Desde o .NET 10, os comandos de pacotes têm uma ordem nova, com a **coisa** primeiro e a ação depois:

| Antes | Agora |
|---|---|
| `dotnet add package Serilog` | `dotnet package add Serilog` |
| `dotnet list package` | `dotnet package list` |
| `dotnet remove package Serilog` | `dotnet package remove Serilog` |
| `dotnet add reference ../Lib` | `dotnet reference add ../Lib` |

Os antigos continuam funcionando. Os novos agrupam tudo, então `dotnet package --help` já mostra o que existe.

Esta lição traz os comandos do dia a dia, e dois que podem surpreender.

## Use Cases

- Escrever scripts de pipeline.
- Ter as mesmas ferramentas em todas as máquinas do time.
- Ganhar tempo ao programar, com o `dotnet watch`.

## Deep Dive

Rodei os comandos nos SDKs 10.0 e 11.0.

### Os de todo dia

```bash
dotnet new webapi -n Shop          # criar um projeto
dotnet build                       # compilar
dotnet run                         # compilar e rodar
dotnet test                        # rodar os testes
dotnet publish -c Release          # preparar para o servidor
dotnet watch                       # rodar, e aplicar o que você muda
```

O `dotnet watch` troca o código com o programa **rodando**. Em um teste, mudei um texto e ele apareceu sem reiniciar. Quando a mudança é grande demais, ele reinicia sozinho.

### Cuidado 1: o `package update` atualiza muito

```text
$ dotnet package update
    Updating Humanizer.Core 2.14.1 to 3.0.10.
```

Foi da versão 2 para a 3, o que pode quebrar o seu código. Veja antes, e depois escolha:

```bash
dotnet package list --outdated          # o que está velho
dotnet package list --vulnerable        # o que tem uma falha conhecida
dotnet package add Serilog --version 4.2.0
```

### Cuidado 2: o `tool exec` baixa e roda

```bash
dotnet tool exec dotnetsay@2.1.7 -- hi        # ou: dnx dotnetsay@2.1.7 -- hi
```

Ele roda uma ferramenta sem instalar, como o `npx`. Nos SDKs recentes (testei o 10.0.405 e o 11.0.101), ele **não** pede confirmação sem um terminal. Ou seja, no pipeline ele roda direto um código da internet. Escreva sempre a versão.

### Ferramentas do time

Para ter a mesma versão para todos, use uma lista no repositório:

```bash
dotnet new tool-manifest
dotnet tool install dotnet-ef
dotnet tool restore                # quem clona o projeto roda só isto
```

Isso cria um arquivo `dotnet-tools.json`. Faça commit dele.

### Mudando uma configuração só desta vez

```bash
dotnet build -p:Version=1.2.3
```

Ela vence o que está escrito no projeto. Para ver o valor final: `dotnet msbuild -getProperty:Version`.

### Só uma parte da solution

Em uma solution grande, crie um filtro. Funcionou no 10.0.405 e no 11.0.101:

```bash
dotnet new slnf --parent-solution Shop.slnx --name Backend
dotnet sln Backend.slnf add src/Api/Api.csproj
dotnet build Backend.slnf
```

## Trade-offs

- **Em scripts, use uma forma só**: a nova é mais fácil de ler. Se alguém ainda usa o SDK 9, fique com a antiga.
- **Os comandos mudam com o SDK**: fixe a versão com o [global.json](dotnet-support-lifecycle-and-choosing-a-target), e o pipeline não quebra sozinho.
- **O `-p:` é fácil de esquecer**: o que é permanente vai no projeto.
- **O `dotnet watch` não substitui um início limpo**: antes de terminar, pare e rode de novo.

## Documentation Links

- [.NET CLI overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/) (doc)
- [What's new in the SDK and tooling for .NET 10, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-10/sdk) (doc)
- [dotnet tool exec, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-tool-exec) (doc)
- [dotnet package update, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-package-update) (doc)
- [dotnet package download, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-package-download) (doc)
- [dotnet sln, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-sln) (doc)
- [What's new in the SDK and tooling for .NET 11, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/sdk) (doc)
- [dotnet watch, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-watch) (doc)
- [.NET tools overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/global-tools) (doc)
