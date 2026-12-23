---
version: 1.0
updatedAt: 2026-12-23
title: "Segurança no Pipeline .NET: CodeQL, Segredos e Varredura de Imagem"
summary: "Quatro perguntas que o pipeline deve responder além de 'funciona?', com o que cada ferramenta acha e deixa passar: analisadores que ficam calados por padrão, um token que só aparece no histórico do Git, o aviso do NuGet que não para nada, e três imagens base comparadas no Trivy."
---
## Objective

Um pipeline que só compila e roda testes responde "funciona?". Outras quatro perguntas cabem no mesmo lugar, e cada uma pede uma ferramenta diferente: **escrevi uma falha?**, **commitei uma senha?**, **algum pacote tem uma falha conhecida?** e **a imagem tem?**

A segunda é mais comum do que parece. Meli, McNiece e Reaves acompanharam commits públicos no GitHub por quase seis meses e encontraram segredos vazados em mais de 100.000 repositórios, com milhares de novos por dia.

Este concept mostra o que cada verificação encontra, e o que deixa passar, em um projeto .NET. Assinatura, SBOM e Source Link estão em `ci-cd-for-dotnet-github-actions-sbom-sourcelink-and-signing`.

## Use Cases

- **Um projeto novo**, para nascer com as verificações ligadas.
- **Um projeto existente**, para escolher a ordem de ligá-las.
- **Responder a um questionário de segurança** com evidência, e não com promessas.

## Deep Dive

### O seu código: analisadores e CodeQL

O SDK já tem regras de segurança, e a maioria fica calada por padrão. A mesma classe, com SQL montado por concatenação e um hash MD5:

| Projeto | Avisos sobre o código |
|---|---|
| padrão | **nenhum** |
| `<AnalysisModeSecurity>All</AnalysisModeSecurity>` | CA2100 (SQL) e CA5351 (MD5) |

```xml
<!-- Directory.Build.props -->
<PropertyGroup>
  <AnalysisModeSecurity>All</AnalysisModeSecurity>
</PropertyGroup>
```

Custa uma linha e roda em todo build, na máquina de quem programa.

Essas regras olham um ponto do código. O **CodeQL** segue o dado: do parâmetro de um endpoint, passando por três métodos, até o comando SQL. Encontra mais, e leva minutos. É gratuito para repositórios públicos no GitHub:

```yaml
name: codeql
on:
  pull_request:
  schedule: [{ cron: "0 5 * * 1" }]
permissions:
  contents: read
  security-events: write
jobs:
  analyze:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: github/codeql-action/init@v4
        with: { languages: csharp, build-mode: none }
      - uses: github/codeql-action/analyze@v4
```

### Segredos: olhe o histórico

Um token foi commitado no `appsettings.json` e removido no commit seguinte:

| O que o gitleaks varreu | Resultado |
|---|---|
| os arquivos atuais | `no leaks found` |
| o histórico do Git | **`github-pat` em `appsettings.json`** |

Apagar do arquivo não apaga do repositório. No CI, o `actions/checkout` traz só o último commit por padrão, e a varredura não acharia nada:

```yaml
- uses: actions/checkout@v5
  with: { fetch-depth: 0 }
- run: docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:latest git /repo --redact
```

Se encontrar algo, o primeiro passo é **revogar o segredo**, e não reescrever o histórico. Alguém já pode tê-lo copiado. Depois ligue a push protection do GitHub, que recusa o push antes de o segredo chegar, e use `dotnet user-secrets` na máquina de desenvolvimento.

### Pacotes: o NuGet já avisa

O `dotnet restore` compara os pacotes com a base de vulnerabilidades:

```
warning NU1903: Package 'System.Text.Json' 8.0.4 has a known high severity vulnerability
warning NU1902: Package 'Microsoft.Identity.Client' 4.54.1 has a known moderate severity vulnerability
```

O segundo é transitivo: veio com o `Azure.Identity`, e não está no arquivo do projeto. Mas um aviso não para nada, e em um log longo ninguém vê. Transforme os graves em erro:

```xml
<PropertyGroup>
  <NuGetAuditMode>all</NuGetAuditMode>
  <WarningsAsErrors>$(WarningsAsErrors);NU1903;NU1904</WarningsAsErrors>
</PropertyGroup>
```

Com isso, o restore do mesmo projeto falhou. Detalhes em `nuget-supply-chain-audit-lock-files-and-publish-age`.

### A imagem: a base importa

As três imagens base do .NET 10, varridas com o Trivy no mesmo dia:

| Imagem | Tamanho | Vulnerabilidades |
|---|---|---|
| `aspnet:10.0` | 370 MB | 44 (39 médias, 5 baixas) |
| `aspnet:10.0-alpine` | 194 MB | 18 (**9 altas**, 6 médias, 3 baixas) |
| `aspnet:10.0-noble-chiseled` | 185 MB | 25 (todas médias) |

Os números mudam todo dia, e o menor total não foi o de menor gravidade. O que não muda é a lógica: menos pacotes, menos para corrigir. A chiseled não tem shell nem gerenciador de pacotes, e roda com um usuário que não é root.

```yaml
- run: >
    docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy:latest
    image --exit-code 1 --severity HIGH,CRITICAL --ignore-unfixed my-app:${{ github.sha }}
```

`--ignore-unfixed` deixa de fora o que ainda não tem correção: falhar um build por algo que ninguém pode resolver só ensina as pessoas a ignorar a verificação.

E varra também o que está **em produção**, todo dia. Uma imagem aprovada hoje pode ter uma falha crítica amanhã, sem ninguém ter mexido nela. Reconstrua com regularidade para receber as correções da base.

### O que bloqueia e o que só avisa

| Verificação | No pull request | Todo dia |
|---|---|---|
| analisadores, segredos | bloqueia | |
| CodeQL | bloqueia em alertas novos | sim |
| pacotes, imagem | bloqueia se alta **e** com correção | sim, abre uma tarefa |

Uma vulnerabilidade nova é publicada a qualquer momento. Se ela bloquear todo pull request, a correção de um erro em produção pode ficar presa atrás dela. Por isso a verificação diária abre uma tarefa, em vez de só falhar.

### O pipeline também é um alvo

Ele tem as credenciais para publicar. Dê o mínimo: `permissions: contents: read` no topo e mais só no job que precisa, OIDC no lugar de chaves guardadas, e actions fixadas pelo SHA do commit em vez de uma tag que pode ser movida.

## Trade-offs

- **Comece com pouco e torne obrigatório.** Quatro ferramentas com 300 alertas antigos são ignoradas em uma semana. Ligue uma, resolva ou registre o que existe, bloqueie os novos, e passe para a próxima.
- **Falsos positivos precisam de uma saída.** Permita dispensar com um motivo escrito e uma data de validade. Sem isso, as pessoas desligam a verificação inteira.
- **Mais ferramentas não são mais segurança.** Duas que olham a mesma coisa dão o dobro de alertas. As quatro perguntas acima bastam para começar.
- **Nenhuma delas entende a sua regra de negócio.** Um endpoint que mostra o pedido de outro cliente passa em todas. Isso exige um teste e uma revisão.

## Documentation Links

- [How Bad Can It Git? Characterizing Secret Leakage in Public GitHub Repositories, Meli, McNiece e Reaves, NDSS 2019](https://www.ndss-symposium.org/ndss-paper/how-bad-can-it-git-characterizing-secret-leakage-in-public-github-repositories/) (paper)
- [About code scanning with CodeQL, GitHub Docs](https://docs.github.com/en/code-security/code-scanning/introduction-to-code-scanning/about-code-scanning-with-codeql) (doc)
- [CA2100: Review SQL queries for security vulnerabilities, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/quality-rules/ca2100) (doc)
- [Auditing package dependencies, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/auditing-packages) (doc)
- [Official .NET container images, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/docker/container-images) (doc)
- [Gitleaks](https://github.com/gitleaks/gitleaks) (doc)
- [Trivy](https://trivy.dev/) (doc)
