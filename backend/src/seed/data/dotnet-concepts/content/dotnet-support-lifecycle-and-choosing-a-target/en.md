---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

Each version of .NET has an end date. After it, the program continues to run, but the security fixes stop. This is the situation in December 2026:

| Version | Type | End of support |
|---|---|---|
| .NET 11 | STS | November 14, 2028 |
| .NET 10 | LTS | November 14, 2028 |
| .NET 9 | STS | **Ended** on November 10, 2026 |
| .NET 8 | LTS | **Ended** on November 10, 2026 |

For a new project, choose 10 or 11. Both end on the same day. This lesson explains these acronyms, how to have the whole team compile with the same version, and why a program refuses to start on another machine.

## Use Cases

- Choosing the version of a new project.
- Planning when to leave .NET 8 or 9.
- Solving "it compiles on my machine, but not on the server".

## Deep Dive

The dates came from the [official list](https://github.com/dotnet/core/blob/main/release-notes/releases-index.json), read in December 2026. They may change: check there before a plan.

### LTS and STS

A new version comes out every November, alternating:

| Type | Support | Quality |
|---|---|---|
| **LTS** (long) | 3 years | The same |
| **STS** (standard) | 2 years | The same |

As an STS comes out one year after an LTS, the two end together. So, choosing the STS no longer means less time.

You also need to have the latest fix. A server with `10.0.0`, when `10.0.16` already exists, is not covered. In the last 6 months of each version, only security fixes arrive.

### SDK and runtime are two things

| | Used for | Example |
|---|---|---|
| **SDK** | Compiling | `10.0.405` |
| **Runtime** | Running | `10.0.16` |

```bash
dotnet --list-sdks
dotnet --list-runtimes
```

A new SDK also compiles for old versions. When the target no longer has support, it warns: `warning NETSDK1138: The target framework 'net7.0' is out of support`.

### The same SDK for the whole team

Without configuration, the newest SDK of each machine is used. A `global.json` file at the root of the repository solves it:

```json
{
  "sdk": {
    "version": "9.0.300",
    "rollForward": "latestPatch"
  }
}
```

With SDKs 9.0.307 and 10.0.100 installed, this is what I got:

| Asked for | `rollForward` | Used |
|---|---|---|
| `9.0.300` | `latestPatch` | 9.0.307 |
| `9.0.100` | `latestFeature` | 9.0.307 |
| `9.0.400` | `latestFeature` | Error: there is none |
| `8.0.100` | `latestMajor` | 10.0.100 |

`latestFeature` is a good default: it defines a minimum, and accepts the fixes.

### Why the program does not start

When starting, .NET looks for a runtime of the **same major version**. I ran the same program:

| Situation | Result |
|---|---|
| Made for 8, with 8 installed | Runs on 8.0.34 |
| Made for 7, without 7 installed | `You must install or update .NET` |
| Made for 8, with `DOTNET_ROLL_FORWARD=LatestMajor` | Runs on 10.0.0 |

The last option exists for emergencies. Between major versions, behavior may change, so test.

### In containers

| Tag | What it does |
|---|---|
| `aspnet:10.0` | Always the latest fix, when you rebuild |
| `aspnet:10.0.16` | Always the same |

## Trade-offs

- **Changing every year or every two**: with STS you receive new things sooner, but update every year.
- **A very strict `global.json` gets in the way**: with `disable`, whoever has another version does not compile anything.
- **A fixed tag needs someone to update it**: use Dependabot or Renovate. Without this, it stops receiving fixes.
- **For libraries, the rule is another one**: aim at the oldest version that your users still have.

## Documentation Links

- [.NET and .NET Core official support policy](https://dotnet.microsoft.com/en-us/platform/support/policy/dotnet-core) (doc)
- [.NET releases, patches, and support, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/releases-and-support) (doc)
- [Select which .NET version to use, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/versions/selection) (doc)
- [global.json overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/global-json) (doc)
- [.NET container images, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/docker/container-images) (doc)
