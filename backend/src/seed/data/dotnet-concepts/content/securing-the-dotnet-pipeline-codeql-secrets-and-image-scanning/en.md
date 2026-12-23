---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

A pipeline that only compiles and runs tests answers "does it work?". Four other questions fit in the same place, and each needs a different tool: **did I write a flaw?**, **did I commit a password?**, **does a package have a known flaw?** and **does the image have one?**

The second is more common than it seems. Meli, McNiece and Reaves followed public commits on GitHub for almost six months and found secrets leaked in more than 100,000 repositories, with thousands of new ones every day.

This concept shows what each check finds, and what it lets through, in a .NET project. Signing, SBOM and Source Link are in `ci-cd-for-dotnet-github-actions-sbom-sourcelink-and-signing`.

## Use Cases

- **A new project**, to be born with the checks on.
- **An existing project**, to choose the order in which to turn them on.
- **Answering a security questionnaire** with evidence, and not with promises.

## Deep Dive

### Your code: analyzers and CodeQL

The SDK already has security rules, and most of them are quiet by default. The same class, with SQL built by concatenation and an MD5 hash:

| Project | Warnings about the code |
|---|---|
| default | **none** |
| `<AnalysisModeSecurity>All</AnalysisModeSecurity>` | CA2100 (SQL) and CA5351 (MD5) |

```xml
<!-- Directory.Build.props -->
<PropertyGroup>
  <AnalysisModeSecurity>All</AnalysisModeSecurity>
</PropertyGroup>
```

It costs one line and runs on every build, on the programmer's machine.

These rules look at one point in the code. **CodeQL** follows the data: from the parameter of an endpoint, through three methods, to the SQL command. It finds more, and takes minutes. It is free for public repositories on GitHub:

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

### Secrets: look at the history

A token was committed in `appsettings.json` and removed in the next commit:

| What gitleaks scanned | Result |
|---|---|
| the current files | `no leaks found` |
| the Git history | **`github-pat` in `appsettings.json`** |

Deleting from the file does not delete from the repository. In CI, `actions/checkout` brings only the last commit by default, and the scan would find nothing:

```yaml
- uses: actions/checkout@v5
  with: { fetch-depth: 0 }
- run: docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:latest git /repo --redact
```

If it finds something, the first step is to **revoke the secret**, and not to rewrite the history. Someone may already have copied it. Then turn on GitHub's push protection, which refuses the push before the secret arrives, and use `dotnet user-secrets` on the development machine.

### Packages: NuGet already warns

`dotnet restore` compares the packages with the vulnerability database:

```
warning NU1903: Package 'System.Text.Json' 8.0.4 has a known high severity vulnerability
warning NU1902: Package 'Microsoft.Identity.Client' 4.54.1 has a known moderate severity vulnerability
```

The second is transitive: it came with `Azure.Identity`, and is not in the project file. But a warning does not stop anything, and in a long log nobody sees it. Turn the serious ones into errors:

```xml
<PropertyGroup>
  <NuGetAuditMode>all</NuGetAuditMode>
  <WarningsAsErrors>$(WarningsAsErrors);NU1903;NU1904</WarningsAsErrors>
</PropertyGroup>
```

With this, the restore of the same project failed. Details in `nuget-supply-chain-audit-lock-files-and-publish-age`.

### The image: the base matters

The three .NET 10 base images, scanned with Trivy on the same day:

| Image | Size | Vulnerabilities |
|---|---|---|
| `aspnet:10.0` | 370 MB | 44 (39 medium, 5 low) |
| `aspnet:10.0-alpine` | 194 MB | 18 (**9 high**, 6 medium, 3 low) |
| `aspnet:10.0-noble-chiseled` | 185 MB | 25 (all medium) |

The numbers change every day, and the smallest total was not the one with the lowest severity. What does not change is the logic: fewer packages, less to correct. The chiseled one has no shell and no package manager, and runs as a non-root user.

```yaml
- run: >
    docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy:latest
    image --exit-code 1 --severity HIGH,CRITICAL --ignore-unfixed my-app:${{ github.sha }}
```

`--ignore-unfixed` leaves out what has no correction yet: failing a build for something no one can solve only teaches people to ignore the check.

And scan also what is **in production**, every day. An image approved today can have a critical flaw tomorrow, without anyone having touched it. Rebuild regularly to receive the corrections of the base.

### What blocks and what only warns

| Check | On the pull request | Every day |
|---|---|---|
| analyzers, secrets | blocks | |
| CodeQL | blocks on new alerts | yes |
| packages, image | blocks if high **and** with a correction | yes, opens a task |

A new vulnerability is published at any time. If it blocks every pull request, the correction of a production error can get stuck behind it. That is why the daily check opens a task, instead of only failing.

### The pipeline is also a target

It has the credentials to publish. Give the minimum: `permissions: contents: read` at the top and more only in the job that needs it, OIDC instead of stored keys, and actions fixed by commit SHA instead of a tag that can be moved.

## Trade-offs

- **Start with little and make it mandatory.** Four tools with 300 old alerts are ignored in a week. Turn on one, solve or record what exists, block the new ones, and move on to the next.
- **False positives need a way out.** Allow dismissing with a written reason and an expiry date. Without that, people turn off the whole check.
- **More tools do not mean more security.** Two that look at the same thing give twice the alerts. The four questions above are enough to begin.
- **None of them understands your business rule.** An endpoint that shows another customer's order passes in all of them. That requires a test and a review.

## Documentation Links

- [How Bad Can It Git? Characterizing Secret Leakage in Public GitHub Repositories, Meli, McNiece and Reaves, NDSS 2019](https://www.ndss-symposium.org/ndss-paper/how-bad-can-it-git-characterizing-secret-leakage-in-public-github-repositories/) (paper)
- [About code scanning with CodeQL, GitHub Docs](https://docs.github.com/en/code-security/code-scanning/introduction-to-code-scanning/about-code-scanning-with-codeql) (doc)
- [CA2100: Review SQL queries for security vulnerabilities, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/quality-rules/ca2100) (doc)
- [Auditing package dependencies, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/auditing-packages) (doc)
- [Official .NET container images, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/docker/container-images) (doc)
- [Gitleaks](https://github.com/gitleaks/gitleaks) (doc)
- [Trivy](https://trivy.dev/) (doc)
