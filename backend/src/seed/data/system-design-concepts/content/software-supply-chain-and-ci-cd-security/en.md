---
version: 1.0
updatedAt: 2026-12-23
title: "Software Supply Chain and CI/CD Security"
description: "What each security check in a pipeline catches and what it misses: secret scanning, dependency and image scanning, SBOM, pinned actions, install scripts, signatures and provenance. Every check was run on a small example, and the lesson shows the output."
difficulty: Intermediate
readingTime: 14
tags:
  - Security
  - CI/CD
  - Supply Chain
  - Reliability
prerequisites: []
related:
  - label: "Authentication and Authorization at Scale"
    slug: authentication-and-authorization-at-scale
  - label: "Progressive Delivery: Canary, Blue-Green, and Feature Flags"
    slug: progressive-delivery-canary-blue-green-and-feature-flags
---

## Overview

Most of the code you ship was not written by you, and all of it passes through a machine that holds your credentials. The first fact is the **software supply chain** problem: a dependency, a base image or a build action can be the attacker's way in. The second makes the CI/CD pipeline a target as valuable as production.

In 1984 Ken Thompson described a compiler that inserted a backdoor into the programs it compiled, and into new copies of itself, with nothing visible in the source. His conclusion was that you cannot fully trust code you did not create yourself. In 2020, Ohm and colleagues studied 174 malicious packages published to npm, PyPI, RubyGems and Maven Central. On average, a package stayed available for 209 days before being reported.

A pipeline cannot remove the need for trust. It can make trust explicit, narrow, and checkable. This lesson goes through the checks in the order the code meets them, and says what each one does **not** see.

## The Path from Commit to Production

```mermaid
flowchart LR
    A[Commit] --> B[Dependencies]
    B --> C[Build]
    C --> D[Image]
    D --> E[Deploy]
    A -.- A1[Secret scan, SAST]
    B -.- B1[Lockfile, SCA, install scripts]
    C -.- C1[Pinned actions, least privilege]
    D -.- D1[Image scan, SBOM, signature]
    E -.- E1[Verify by digest]
```

| Check | Question it answers | What it misses |
|---|---|---|
| Secret scan | Did a credential enter the repository? | Secrets with no known format |
| SAST | Does our code have a dangerous pattern? | Business logic, wrong authorization rules |
| SCA (dependencies) | Do we use a version with a published flaw? | A malicious package nobody reported yet |
| Image scan | Does the base system have a published flaw? | The same, plus software copied in by hand |
| SBOM | What is inside this release? | Whether any of it is safe |
| Signature and provenance | Who built this, from which commit? | Whether the commit is good |

## Secrets: Deleting Is Not Removing

A token was committed in `.env`. The next commit deleted the file and added it to `.gitignore`. Searching the files finds nothing. Searching the history does:

```
files containing the secret now: 0
gitleaks git .
leaks found: 1
```

Anyone with a clone still has it. Rewriting the history does not reach the clones, forks and caches that already exist, so the order matters:

1. **Revoke** the credential and issue another.
2. Check its access log.
3. Only then clean the history, if it is still worth it.

The better fix is to have no long-lived secret at all. With OpenID Connect, the pipeline exchanges a signed identity token for a credential that lasts minutes, and there is nothing to leak from the repository settings.

## Dependencies: Known Flaws and Unknown Packages

A scanner compares the versions in your lockfile with a public database. A `package.json` with two old libraries, `lodash` 4.17.15 and `minimist` 1.2.0, gave 8 flaws (1 critical, 4 high), all 8 with a fixed version available. The lockfile is what makes this work: without it, the scan and the build may resolve different versions.

The scan knows only what has been reported. For a package that is malicious from the start, the 209 days above are the exposure window. What helps there:

- **Check the name.** In the study, 61% of the packages imitated the name of an existing one (typosquatting).
- **Wait before upgrading.** A minimum release age of a few days lets other people find the problem first. Make an exception for security fixes.
- **Block install scripts.** 56% of the packages started their attack at installation, before any of your code imported them.

The last one is easy to test. A package with a `postinstall` that writes a file:

| Command | Did the script run? |
|---|---|
| `npm install` (npm 10.9) | **yes** |
| `npm install --ignore-scripts` | no |
| `pnpm add` (pnpm 11.3) | no, `ERR_PNPM_IGNORED_BUILDS` |

pnpm asks you to approve each package that needs a script. A script that runs in CI can read every environment variable of that step, so do not put a deploy token in the step that installs dependencies.

## Actions: A Tag Can Move

In March 2025 the `tj-actions/changed-files` action was compromised. The attackers moved existing version tags to a malicious commit, which printed the secrets of the pipelines to their logs. It was used by more than 23,000 repositories, and those that referenced a tag got the new code without changing a line.

The mechanism takes four Git commands to reproduce:

```
v1 before: dd86ac89   content: good
v1 after:  c3baa658   content: bad
by SHA dd86ac89       content: good
```

So reference the full commit SHA, and leave the version in a comment so that Dependabot or Renovate can update both:

```yaml
- uses: actions/checkout@<40-character SHA> # v7.0.1
```

This applies to container images too: `node:26-alpine` is a tag, `node@sha256:...` is content. Pinning has a cost. A pinned version receives no fixes by itself, so without an update bot you exchange one risk for another.

## The Pipeline's Own Permissions

```yaml
permissions: {}            # nothing by default

jobs:
  test:
    permissions:
      contents: read
  publish:
    needs: test
    environment: production   # approval and secrets live here
    permissions:
      contents: read
      id-token: write         # short-lived identity, no stored key
```

- **Separate jobs by trust.** The one that runs code from a pull request must not be able to publish.
- **Be careful with `pull_request_target`.** It runs with the secrets of the main repository. Checking out the code of a fork in it hands those secrets to a stranger.
- **Do not paste user text into a script.** A pull request title is input. `run: echo "${{ github.event.pull_request.title }}"` executes what is in it. Pass it through `env:` and use `"$TITLE"`.
- **Self-hosted runners keep state.** On a public repository, a pull request can leave something behind for the next job. Use disposable runners.

## Images: Most of the Flaws Come with the Base

The same scanner, on the same day (2026-12-23), on two base images with no application:

| Image | Flaws | With a fix available |
|---|---|---|
| `node:18.12-alpine` | 163 (1 critical, 77 high) | 161 |
| `node:26-alpine` | 41 (0 critical, 26 high) | 40 |

Nobody on the team wrote any of them. The cheapest fix is to rebuild often on a current base, including when your code has not changed. The second one is a smaller image: a multi-stage build, without the compiler and the package manager in the final stage.

An image that was clean on the day of the build does not stay clean. Scan what is **running**, on a schedule, and not only what is being built.

A gate needs a rule people can obey. "Fail on critical or high **with a fix available**" can be followed. "Fail on any flaw" gets turned off in the second week. For an exception, record the reason and an expiry date.

## SBOM: The List You Need on the Worst Day

A **software bill of materials** lists every component of a release, in a standard format such as CycloneDX or SPDX:

```
trivy fs --format cyclonedx --output sbom.json .
CycloneDX 1.7: lodash@4.17.15, minimist@1.2.0
```

It protects nothing by itself. Its value appears when a serious flaw is announced and the question is "which of our 80 services have this library?". With stored SBOMs that is a search. Without them, it is a week of asking around. Generate it in the build, and keep it with the release.

## Signatures and Provenance: Who Built This

A signature ties an image to a key. With `cosign`, a signed image and one that is not:

```
cosign verify --key cosign.pub registry/app@sha256:e233f2...
  - The signatures were verified against the specified public key

cosign verify --key cosign.pub registry/app@sha256:e77b40...
Error: no signatures found
```

**Provenance** says more: which repository, which commit and which workflow produced the file. A real example, with the GitHub CLI's own release:

```
gh attestation verify gh_2.95.0_linux_amd64.tar.gz -R cli/cli      exit code 0
  workflow: cli/cli/.github/workflows/deployment.yml@refs/heads/trunk
  commit:   70bb306bd25eb407f90eabefd98824aed62cf519
  runner:   github-hosted

# the same file with one extra byte
Error: no attestations found                                       exit code 1
```

The SLSA framework puts this into levels for the build:

| Level | Requires | Protects against |
|---|---|---|
| L1 | Provenance exists | Mistakes, lack of documentation |
| L2 | Signed, on a hosted build platform | Tampering after the build |
| L3 | Hardened build platform | Tampering during the build |

Two warnings. A signature nobody verifies is decoration: the check has to be in the deploy, and has to refuse. And provenance proves origin, not quality. If the attacker gets a commit into the main branch, the build signs it like any other, which is why code review and branch protection are part of this chain.

## Trade-offs

- **Every check costs time in each pull request.** Run the quick ones there (secrets, dependencies) and the slow ones on a schedule. A pipeline that takes 40 minutes is one people learn to go around.
- **False positives use up trust.** A flaw in a function you never call is still reported. Prioritize by exposure and by the existence of a fix, not only by the severity number.
- **Pinning versus freshness.** Pinned versions are predictable and grow old. Pin **and** automate the update, or do neither.
- **A waiting period delays the good fixes too.** The rule that avoids a malicious release on day one also holds back a correction. Security updates need their own faster path.
- **The scanner is also a dependency.** It runs in your pipeline with access to your code. Pin it, and give it no secrets.
- **Where to begin.** Lockfile, secret scan, dependency scan, minimal permissions and pinned actions take about a day and cover the most common cases. SBOM, signatures and provenance come next, when someone is going to consult or verify them.

## Interview Questions

- A developer committed a key and deleted it in the next commit. What do you do, and in what order?
- Why does a dependency scan not detect a malicious package published yesterday? What reduces that risk?
- What is the difference between referencing an action by tag and by SHA? What do you lose with the SHA?
- What does a valid signature on an image prove, and what does it not prove?
- How would you find out, in ten minutes, which services use a library with a flaw announced today?
- Why is it dangerous to check out a fork's code in a `pull_request_target` workflow?

## References

- [Reflections on Trusting Trust (Ken Thompson, Communications of the ACM, 1984)](https://doi.org/10.1145/358198.358210)
- [Backstabber's Knife Collection: A Review of Open Source Software Supply Chain Attacks (Ohm, Plate, Sykosch and Meier, DIMVA 2020)](https://arxiv.org/abs/2005.09535)
- [SLSA v1.2: Build Track](https://slsa.dev/spec/v1.2/build-track-basics)
- [GitHub Docs: Secure use reference for GitHub Actions](https://docs.github.com/en/actions/reference/security/secure-use)
- [GitHub Docs: Artifact attestations](https://docs.github.com/en/actions/concepts/security/artifact-attestations)
- [CVE-2025-30066: tj-actions/changed-files](https://github.com/advisories/GHSA-mrrh-fwg8-r2c3)
- [OWASP Top 10 CI/CD Security Risks](https://owasp.org/www-project-top-10-ci-cd-security-risks/)
- [Sigstore: Signing with Cosign](https://docs.sigstore.dev/cosign/signing/overview/)
