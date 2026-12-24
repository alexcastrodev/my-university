---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

I cloned the same repository into two folders and compiled. The files should be equal:

| Configuration | Folder A | Folder B |
|---|---|---|
| Default | `014fc676...` | `7f9b50bf...` |
| `ContinuousIntegrationBuild=true` | `edc5b561...` | `edc5b561...` |

By default, .NET writes the path of the folder inside the file. With one line, both become equal, and anybody can prove from which code your `.dll` came.

This lesson brings a ready pipeline: one part that checks each change, and another that publishes.

## Use Cases

- Preventing broken code from entering the main branch.
- Publishing a package without a stored password.
- Answering "which version of this library is in production?".

## Deep Dive

I ran the commands on SDKs 10.0.405 and 11.0.101. The parts that depend on GitHub and nuget.org come from the documentation.

### Checking each change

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

What each step guarantees:

| Step | Stops when |
|---|---|
| `restore --locked-mode` | The packages are not [those of the lock file](nuget-supply-chain-audit-lock-files-and-publish-age) |
| `format --verify-no-changes` | The style is wrong |
| `build` | It does not compile, or [there is a warning](analyzers-editorconfig-and-build-quality-gates) |
| `test` | A test fails |

Three details are worth copying. `permissions: contents: read` gives the minimum of access. `timeout-minutes` stops a stuck test. And `--no-restore` and `--no-build` avoid doing the same work twice.

### Publishing without a password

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

There is no stored key. You register your repository on nuget.org, GitHub proves who it is, and receives a key that is valid for one hour. This is called **trusted publishing**.

To publish, create a tag: `git tag v1.2.0 && git push --tags`. To take the version number from the tag, use the `MinVer` package. It needs the whole history, and that is why there is `fetch-depth: 0`. Without it, the version came out as `0.0.0-alpha.0`.

`--skip-duplicate` lets you run again if it stopped in the middle.

### From which code did this file come?

Put it in `Directory.Build.props`:

```xml
<PropertyGroup Condition="'$(CI)' == 'true'">
  <ContinuousIntegrationBuild>true</ContinuousIntegrationBuild>
</PropertyGroup>
```

Only in the pipeline: on your machine, it gets in the way of the debugger.

The `.dll` came out equal on both SDKs. The whole `.nupkg` came out equal only on SDK 11. On 10, compare the files inside it.

SDK 10 also records the commit in the package, if the repository has an address. The debugger uses this to show the original code: it is **Source Link**.

### The list of what goes inside

An **SBOM** is a list with all the packages of a version. When a serious flaw comes out, you search the lists, and not the projects:

```bash
dotnet tool install CycloneDX
dotnet dotnet-CycloneDX src/Shop/Shop.csproj -o sbom -F Json
```

Generate one for each version, and keep it together with it.

### Signing

nuget.org already signs everything that it delivers. Your own signature needs a paid certificate, and matters more in companies that require it. I tested with one that I created myself: it signed, and the check refused it, because nobody trusts it (`NU3018`). When I changed a file inside the package, the error was `NU3008`.

## Trade-offs

- **A slow pipeline is ignored**: leave the fast checks first, and measure the time of each one.
- **Fix the actions of others by the commit**, and not by the tag: a tag can be moved to another code.
- **Be careful with `pull_request_target`**: it gives your secrets to code from strangers.
- **A coverage target avoids deleting tests, and does not measure quality**: 80% covered can test nothing.
- **To look for flaws and passwords in the code**, there is another lesson: [securing the pipeline](securing-the-dotnet-pipeline-codeql-secrets-and-image-scanning).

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
