---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

Each package that you install is code from a stranger, running on your server. When a popular package is invaded, somebody usually notices in a few days. So .NET 11 brought a simple idea: **do not accept packages that are too new**.

I tested the same configuration on two SDKs. To see the effect without waiting, I used an exaggerated age:

| SDK | `dotnet package add Newtonsoft.Json` chose |
|---|---|
| 11.0.101 | 13.0.3, the old one, as asked |
| 10.0.405 | 13.0.4, the newest: it **ignored the configuration, without any warning** |

This lesson shows four protections, and what each one does not see.

## Use Cases

- Stopping the build when a package has a serious flaw.
- Making sure that the server receives the same files that you tested.
- Reducing the risk of installing a package invaded yesterday.

## Deep Dive

I ran everything on SDKs 10.0.405 and 11.0.101.

| Protection | Avoids | Does not avoid |
|---|---|---|
| Audit | Packages with a **known** flaw | A flaw that nobody discovered |
| Lock file | A package that changed since the last time | The first time |
| [Source mapping](central-package-management-and-package-source-mapping) | A package from the wrong source | A bad package in the right source |
| Minimum age | A package that is too new | A version that you wrote by hand |

None is enough alone. The first two are worth it in every project:

```xml
<PropertyGroup>
  <RestorePackagesWithLockFile>true</RestorePackagesWithLockFile>
  <WarningsAsErrors>$(WarningsAsErrors);NU1903;NU1904</WarningsAsErrors>
</PropertyGroup>
```

### 1. Audit

It is already on. When restoring, it warns, even about packages that came with others:

```text
warning NU1903: Package 'Microsoft.Extensions.Caching.Memory' 8.0.0 has a known high severity vulnerability
```

But a warning does not stop anything. With `WarningsAsErrors`, it became an error. The codes go from `NU1901` (low) to `NU1904` (critical).

Careful with a trap: the command below shows the flaws, and ends **with success** (code 0). It does not serve to stop the pipeline.

```bash
dotnet list package --vulnerable --include-transitive
```

If there is no correction yet, accept only that flaw, with a reason and a date:

```xml
<!-- no fix yet, review on 2027-02-01 -->
<ItemGroup>
  <NuGetAuditSuppress Include="https://github.com/advisories/GHSA-qj66-m88j-hmgj" />
</ItemGroup>
```

### 2. Lock file

`packages.lock.json` keeps the signature of each file. Commit it, and in the pipeline:

```bash
dotnet restore --locked-mode
```

| Error | What it means |
|---|---|
| `NU1004` | Somebody changed a version and did not update the file |
| `NU1403` | **Same version, different content.** Stop and investigate |

I changed one signature by hand, and the second error appeared, even with the package already on the machine.

### 3. Minimum age (.NET 11)

In `nuget.config`, for 3 days:

```xml
<packageSources>
  <clear />
  <add key="nuget.org" value="https://api.nuget.org/v3/index.json" minPublishAgeHours="72" />
</packageSources>
<minPublishAgeExceptions>
  <package pattern="Contoso.*" />
</minPublishAgeExceptions>
```

What I saw on SDK 11:

| Situation | Result |
|---|---|
| `package add`, without a version | Chooses one that is old enough |
| `package add --version 13.0.4` | Accepts: you asked for it |
| `dotnet restore` | **Does not check the age** |
| `Version="13.0.*"` | Error `NU1020`: they do not work together |

In other words, it protects the moment of **choosing**. And since SDK 10 ignores the attribute, fix the SDK of the team with [global.json](dotnet-support-lifecycle-and-choosing-a-target).

## Trade-offs

- **Stopping on a flaw can block an urgent correction**: a flaw published today stops all the builds. Agree on who can accept it, and for how long.
- **Waiting 3 days also delays the good corrections**: for a serious flaw, ask for the version by hand.
- **The lock file generates work in the reviews**: look at it as code. It is there that a strange package appears.
- **Fewer packages is the best protection**: before adding one, see if .NET does not already do it.

## Lab

In this lab you get `SupplyChain` with **empty methods** (`NotImplementedException`). Your job is to write the project properties for audit and lock files, a `nuget.config` with a minimum publish age and source mapping, and the rules behind version choice, audit codes and locked restore. The core idea is that each defense is a small, checkable rule, and that the traps are in the details: an item that looks like a property, an empty section that must still be written, and two different errors for two different kinds of drift.

**The scenario**

Nothing downloads a package. The tests write your project text to a temp folder and let `dotnet msbuild -getProperty -getItem` evaluate it (no restore, no network), parse your `nuget.config` as XML, and run the pure rules on in-memory data.

- `ProjectFile`: audit and lock file settings.
- `NuGetConfig`: sources, age, exceptions and mapping.
- `PickLatest`, `CheckFloating`: the age rules.
- `Audit`: advisories to warning codes.
- `VerifyLock`: locked restore checks.

**What you will do, step by step**

1. **Write the project file (TODO-00).** `NuGetAuditMode`, `NuGetAuditLevel`, the lock file properties and `WarningsAsErrors` for `NU1901` to `NU1904`. The suppression is an item.
2. **Write the nuget.config (TODO-01).** `minPublishAgeHours` only on sources that have an age, the exceptions section always (even empty) and the source mapping.
3. **Choose a version with an age (TODO-02).** The highest stable version that has reached the age, boundary inclusive, compared numerically. Nothing eligible gives `null`.
4. **Reject floating versions (TODO-03).** `NU1020` when an age is set and the package is not excepted.
5. **Audit (TODO-04).** Match by ID and version, honor `direct` versus `all`, the minimum level and suppression, and map severity to `NU1901` to `NU1904`.
6. **Verify the lock (TODO-05).** `NU1004` when the dependency set or a version changed, `NU1403` when only a hash differs.

**How you know you are done**

`dotnet test` is all green. You should be able to explain why `NuGetAuditSuppress` as a property does nothing, why restore does not enforce the age and which of `NU1004` and `NU1403` is the supply chain signal.

**Optional challenges**

- **TODO-06:** with the .NET 11 SDK, set `--min-publish-age-hours 15000` on nuget.org in a scratch folder and run `dotnet package add Newtonsoft.Json`. Which version is chosen, and which would be without the age?
- **TODO-07:** restore `Microsoft.EntityFrameworkCore` 8.0.0 with `NuGetAuditMode` `all` and then `direct`, then pin the vulnerable transitive package with Central Package Management and restore again.

**Prerequisites:** basic C# and LINQ, the idea of `PackageReference`, `nuget.config` and `packages.lock.json`, and the .NET 10 SDK. The optional challenges need the .NET 11 SDK and nuget.org.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The methods throw `NotImplementedException` and each `TODO-NN` is a comment, so the red tests are your checklist.

## Documentation Links

- [Minimum package publish age, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/consume-packages/minimum-package-publish-age) (doc)
- [Auditing packages for security vulnerabilities, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/auditing-packages) (doc)
- [Best practices for a secure software supply chain, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/security-best-practices) (doc)
- [Restore doesn't search the global packages folder for a higher package version, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/compatibility/sdk/11/restore-global-packages-folder-version-search) (doc)
- [Package Source Mapping, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/consume-packages/package-source-mapping) (doc)
- [dotnet nuget verify, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-nuget-verify) (doc)
