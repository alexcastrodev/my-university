---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

When you write `Version="4.0"`, what arrives? I tested with Serilog, whose newest version was 4.4.2:

| You write | Meaning | Arrived |
|---|---|---|
| `4.0` | 4.0 **or higher** | 4.0.0 |
| `[4.0.0]` | Exactly this one | 4.0.0 |
| `4.0.*` | The latest 4.0 | 4.0.2 |
| `4.*` | The latest 4 | 4.4.2 |

The first row surprises: it accepts newer ones, but takes the **lowest** that works. So, corrections do not arrive on their own.

This lesson shows how NuGet decides, how to solve conflicts, and how to guarantee the same packages in every build.

## Use Cases

- Solving a `NU1605` error.
- Discovering who brought a package that you did not ask for.
- Having equal builds on your machine and in the pipeline.

## Deep Dive

I ran everything on SDKs 10.0.405 and 11.0.101.

### Two packages ask for the same one

```text
your project
 ├─ Serilog.Sinks.Console 6.0.0  ->  asks for Serilog 4.0.0 or higher
 └─ Serilog 4.2.0                ->  you asked
```

The rules:

1. **What you asked for directly wins.** Here, 4.2.0.
2. If you did not ask for it, the lowest version that serves everybody is used.

### The `NU1605` error

I asked for an old Serilog, 3.1.1, together with the package above:

```text
error NU1605: Detected package downgrade: Serilog from 4.0.0 to 3.1.1.
  n -> Serilog.Sinks.Console 6.0.0 -> Serilog (>= 4.0.0)
  n -> Serilog (>= 3.1.1)
```

Reading: a package needs 4.0.0, and you are forcing a lower one. The correct solution is to **raise** yours, or remove the line. Do not silence the error: the other package was made for a newer version, and may break when running.

### Who brought this package?

```bash
dotnet nuget why Shop.csproj Serilog
```

```text
└── Serilog.Sinks.Console (v6.0.0)
    └── Serilog (v4.0.0)
```

It is the first thing to do when a security warning speaks of a package that you never saw.

### Always the same versions

With `4.0.*`, tomorrow's build may be different from today's. To freeze everything:

```xml
<RestorePackagesWithLockFile>true</RestorePackagesWithLockFile>
```

This creates `packages.lock.json`, with the exact version and the signature of each package. Commit it, and in the pipeline use:

```bash
dotnet restore --locked-mode
```

If somebody changed a version and forgot to update the file, it stops with `NU1004`.

### Known flaws

When restoring, NuGet warns:

```text
warning NU1903: Package 'Newtonsoft.Json' 12.0.1 has a known high severity vulnerability
```

Since .NET 10, it also looks at the packages of your packages. If the flaw is in one of these, first update the one that brings it.

## Trade-offs

- **Fixed versions are predictable, and grow old**: use Dependabot or Renovate to propose the updates.
- **The lock file causes conflicts in Git**: when it happens, solve the `.csproj` and run `dotnet restore` again.
- **Asking directly for a package only to correct a flaw** works, but write a comment. Otherwise, nobody knows when it can leave.
- **In many projects, keep the versions in only one place**: see [central management](central-package-management-and-package-source-mapping).

## Lab

In this lab you build a tiny dependency resolver over an in-memory package feed, so you can watch the NuGet restore rules turn into code. You receive `Feed` and `Dep` ready, plus `Pick` and `Run` already written, which call your functions. Your job is to implement `VersionRules` and `Resolver`. The core idea is to feel that `Version="1.2"` does not mean "exactly 1.2" or "the newest", but "the lowest available version that satisfies it", and that the request nearest the root decides each package. No network, no real restore.

**The scenario**

The problem is deciding which version of each package enters the graph and explaining the warnings you know as `NU1605` and `NU1107`.

- `Feed.cs`: `Feed` stores id, version and dependencies in memory, and `Dep` is an edge with the range written as in a project (`"1.0"`, `"[1.0]"`, `"1.*"`). It is already complete.
- `VersionRules.cs`: `Compare` and `Satisfies`, the ordering and range notation rules.
- `Resolver.cs`: `PickLowest`, `PickFloating`, `PickForGroup`, `Resolve` and `Diagnose`. `Pick` and `Run` already call these functions.

The lab uses the `NuGet.Versioning` 6.12.1 package (`NuGetVersion`, `VersionRange`, `VersionComparer`). The tests build small feeds in code and check the resolved versions and the exact diagnostic messages. Nothing depends on time, the network or the file system.

**What you will do, step by step**

1. **Ordering and ranges (TODO-00).** In `Compare`, compare with `VersionComparer.Default` and return only the sign (`1.0.0-beta.2 < 1.0.0`, `1.0 == 1.0.0`, build metadata ignored). In `Satisfies`, use `VersionRange.Parse(...).Satisfies(...)` and notice that `1.0` means `>= 1.0`.
2. **Lowest applicable version (TODO-01).** In `PickLowest`, keep the candidates that satisfy the range and return the lowest one, or null.
3. **Floating ranges (TODO-02).** In `PickFloating`, `1.*` takes the highest matching version and ignores pre-releases. `VersionRange.FindBestMatch` already does that.
4. **Cousins (TODO-03).** In `PickForGroup`, several branches ask for the same package at the same depth: the lowest version that satisfies all the ranges wins, or null.
5. **Nearest wins (TODO-04).** In `Resolve`, walk the graph breadth first from the roots. The first level that requests an id decides it, deeper requests are ignored, and a direct reference beats a transitive one. If the group is unsatisfiable, fall back to `Pick` with the first range.
6. **Diagnostics (TODO-05).** In `Diagnose`, check each edge against what was resolved and produce `NU1101`, `NU1102`, `NU1605` (the direct reference won with a lower version) and `NU1107` (conflict), ordered by id and with versions printed with `ToNormalizedString()`.

**How you know you are done**

`dotnet test` is green. You should be able to explain why `NU1605` disappears when you raise the direct reference, and why a deeper request in the graph does not change the choice.

**Optional challenges**

- **TODO-06:** `Why` returns the shortest chain from a root to a transitive package, like `dotnet nuget why`.
- **TODO-07:** `CheckLocked` compares a lock file with a fresh resolution and returns `NU1004` when they differ, the idea behind `--locked-mode`.

**Prerequisites:** basic C# and LINQ, the idea of `PackageReference`, transitive dependencies and `obj/project.assets.json`, and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The methods start by throwing `NotImplementedException` and each TODO is described in a comment inside them, so the red tests show what is left.

## Documentation Links

- [NuGet package dependency resolution, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/dependency-resolution) (doc)
- [NuGet package version reference, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/package-versioning) (doc)
- [Auditing package dependencies for security vulnerabilities, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/auditing-packages) (doc)
- [Package references in project files, locking dependencies, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/consume-packages/package-references-in-project-files) (doc)
- [Rewriting NuGet Restore in .NET 9, .NET Blog](https://devblogs.microsoft.com/dotnet/rewriting-nuget-restore-in-dotnet-9/) (doc)
