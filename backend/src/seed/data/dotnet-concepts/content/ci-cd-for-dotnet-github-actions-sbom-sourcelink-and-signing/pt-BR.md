---
version: 1.1
updatedAt: 2026-12-24
title: "CI/CD para .NET: GitHub Actions, SBOM, SourceLink e assinatura"
summary: "O mesmo código, compilado em duas pastas, gerou dois arquivos diferentes. Um pipeline pronto para .NET, como publicar sem guardar senha, e como provar de qual código veio um arquivo."
---
## Objective

Clonei o mesmo repositório em duas pastas e compilei. Os arquivos deveriam ser iguais:

| Configuração | Pasta A | Pasta B |
|---|---|---|
| Padrão | `014fc676...` | `7f9b50bf...` |
| `ContinuousIntegrationBuild=true` | `edc5b561...` | `edc5b561...` |

Por padrão, o .NET escreve o caminho da pasta dentro do arquivo. Com uma linha, os dois ficam iguais, e qualquer um pode provar de qual código veio a sua `.dll`.

Esta lição traz um pipeline pronto: uma parte que confere cada mudança, e outra que publica.

## Use Cases

- Impedir que código quebrado entre na branch principal.
- Publicar um pacote sem uma senha guardada.
- Responder "qual versão desta biblioteca está em produção?".

## Deep Dive

Rodei os comandos nos SDKs 10.0.405 e 11.0.101. As partes que dependem do GitHub e do nuget.org vêm da documentação.

### Conferindo cada mudança

```yaml
name: ci
on:
  push: { branches: [main] }
  pull_request:
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-dotnet@v6
        with: { global-json-file: global.json, cache: true, cache-dependency-path: '**/packages.lock.json' }
      - run: dotnet restore --locked-mode
      - run: dotnet format --verify-no-changes --no-restore
      - run: dotnet build -c Release --no-restore
      - run: dotnet test -c Release --no-build
```

O que cada etapa garante:

| Etapa | Para quando |
|---|---|
| `restore --locked-mode` | Os pacotes não são [os do arquivo de lock](nuget-supply-chain-audit-lock-files-and-publish-age) |
| `format --verify-no-changes` | O estilo está errado |
| `build` | Não compila, ou [há um aviso](analyzers-editorconfig-and-build-quality-gates) |
| `test` | Um teste falha |

Três detalhes valem a cópia. `permissions: contents: read` dá o mínimo de acesso. `timeout-minutes` para um teste travado. E `--no-restore` e `--no-build` evitam fazer o mesmo trabalho duas vezes.

### Publicando sem senha

```yaml
name: publish
on:
  push: { tags: ['v*'] }
permissions:
  contents: read
jobs:
  publish:
    runs-on: ubuntu-latest
    environment: nuget
    permissions: { contents: read, id-token: write }
    steps:
      - uses: actions/checkout@v7
        with: { fetch-depth: 0 }
      - uses: actions/setup-dotnet@v6
        with: { global-json-file: global.json }
      - run: dotnet pack -c Release -o out
      - uses: NuGet/login@v1
        id: login
        with: { user: "${{ vars.NUGET_USER }}" }
      - run: dotnet nuget push "out/*.nupkg" -s https://api.nuget.org/v3/index.json -k "${{ steps.login.outputs.NUGET_API_KEY }}" --skip-duplicate
```

Não há chave guardada. Você registra o seu repositório no nuget.org, o GitHub prova quem ele é, e recebe uma chave que vale por uma hora. Isso se chama **trusted publishing**.

Para publicar, crie uma tag: `git tag v1.2.0 && git push --tags`. Para tirar o número da versão da tag, use o pacote `MinVer`. Ele precisa do histórico inteiro, e por isso existe o `fetch-depth: 0`. Sem isso, a versão saiu como `0.0.0-alpha.0`.

O `--skip-duplicate` permite rodar de novo se parou no meio.

### De qual código veio este arquivo?

Ponha no `Directory.Build.props`:

```xml
<PropertyGroup Condition="'$(CI)' == 'true'">
  <ContinuousIntegrationBuild>true</ContinuousIntegrationBuild>
</PropertyGroup>
```

Só no pipeline: na sua máquina, isso atrapalha o depurador.

A `.dll` saiu igual nos dois SDKs. O `.nupkg` inteiro só saiu igual no SDK 11. No 10, compare os arquivos de dentro dele.

O SDK 10 também grava o commit no pacote, se o repositório tem um endereço. O depurador usa isso para mostrar o código original: é o **Source Link**.

### A lista do que vai dentro

Um **SBOM** é uma lista com todos os pacotes de uma versão. Quando sai uma falha grave, você procura nas listas, e não nos projetos:

```bash
dotnet tool install CycloneDX
dotnet dotnet-CycloneDX src/Shop/Shop.csproj -o sbom -F Json
```

Gere um para cada versão, e guarde junto com ela.

### Assinando

O nuget.org já assina tudo que entrega. A sua própria assinatura precisa de um certificado pago, e importa mais em empresas que a exigem. Testei com um que eu mesmo criei: ele assinou, e a conferência recusou, porque ninguém confia nele (`NU3018`). Quando mudei um arquivo dentro do pacote, o erro foi o `NU3008`.

## Trade-offs

- **Um pipeline lento é ignorado**: deixe as conferências rápidas primeiro, e meça o tempo de cada uma.
- **Fixe as actions dos outros pelo commit**, e não pela tag: uma tag pode ser movida para outro código.
- **Cuidado com o `pull_request_target`**: ele entrega os seus segredos a código de estranhos.
- **Uma meta de cobertura evita apagar testes, e não mede qualidade**: 80% coberto pode não testar nada.
- **Para procurar falhas e senhas no código**, há outra lição: [segurança do pipeline](securing-the-dotnet-pipeline-codeql-secrets-and-image-scanning).

## Documentation Links

- [Create a GitHub Actions workflow to build and test .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/devops/dotnet-test-github-action) (doc)
- [Auditing packages, NuGet, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/auditing-packages) (doc)
- [Source Link and .NET libraries, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/library-guidance/sourcelink) (doc)
- [nuget sign command, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/reference/cli-reference/cli-ref-sign) (doc)
- [Code coverage with Microsoft.Testing.Platform, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/testing/microsoft-testing-platform-extensions-code-coverage) (doc)
- [Trusted publishing, nuget.org, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/nuget-org/trusted-publishing) (doc)
- [GitHub Actions documentation, GitHub](https://docs.github.com/en/actions) (doc)
- [Using artifact attestations to establish provenance, GitHub Docs](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations/using-artifact-attestations-to-establish-provenance-for-builds) (doc)
- [Security hardening for GitHub Actions, GitHub Docs](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions) (doc)
- [Dependabot options reference, GitHub Docs](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference) (doc)
- [actions/setup-dotnet, GitHub](https://github.com/actions/setup-dotnet) (doc)
- [NuGet/login, GitHub](https://github.com/NuGet/login) (doc)
- [coverlet, GitHub](https://github.com/coverlet-coverage/coverlet) (doc)
- [MinVer, GitHub](https://github.com/adamralph/minver) (doc)
- [Nerdbank.GitVersioning, GitHub](https://github.com/dotnet/Nerdbank.GitVersioning) (doc)
- [CycloneDX specification, cyclonedx.org](https://cyclonedx.org/) (doc)
- [Microsoft sbom-tool, GitHub](https://github.com/microsoft/sbom-tool) (doc)
