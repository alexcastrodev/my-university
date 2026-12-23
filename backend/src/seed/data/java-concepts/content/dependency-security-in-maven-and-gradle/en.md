---
version: 1.0
updatedAt: 2026-12-23
---
## Objective

You declare one dependency, and the build brings dozens. Each one is code that runs with the permissions of your application, and most of them you did not choose. Dependency security answers three questions: **what is inside**, **does any of it have a known flaw**, and **is the file I downloaded the one it should be**.

Not every alert is equally urgent. Pashchenko and colleagues studied the 200 most popular open source Java libraries used by SAP. About 20% of the vulnerable dependencies were not even deployed, and 81% could be fixed by simply updating. The work is in separating and updating, and not in panicking.

This concept does the entire path with Maven 3.10 and Gradle 9.9, using a real vulnerable dependency.

## Use Cases

- **Finding out whether a new vulnerability affects you**, in minutes.
- **Fixing a transitive dependency** that you did not declare.
- **Detecting a tampered jar** before it runs.
- **Delivering a list of components** (SBOM) to a client or an auditor.

## Deep Dive

### What is inside

A project declares only `spring-boot-starter-log4j2`, version 2.6.1:

```bash
mvn dependency:tree
```

```
\- org.springframework.boot:spring-boot-starter-log4j2:jar:2.6.1
   +- org.apache.logging.log4j:log4j-slf4j-impl:jar:2.14.1
   +- org.apache.logging.log4j:log4j-core:jar:2.14.1
```

`log4j-core` 2.14.1 is the version of Log4Shell, and it does not appear in the `pom.xml`. In Gradle, the command is `gradle dependencies`, and `dependencyInsight --dependency log4j-core` shows who brought it.

### The list as a file: SBOM

```bash
mvn org.cyclonedx:cyclonedx-maven-plugin:makeAggregateBom   # target/bom.json
```

Keep the SBOM of each version published. When the next Log4Shell comes, the question "which of our systems have this?" is a search in files, and not a week of meetings.

### Is there a known flaw?

```bash
osv-scanner scan source -L target/bom.json
```

```
log4j-core 2.14.1   GHSA-jfh8-c2jp-5v3q   CVE-2021-44228   (Log4Shell)
log4j-core 2.14.1   GHSA-7rjr-3q55-vv33   CVE-2021-45046
...
```

Run it on every pull request, and also **every day** on the main branch. The code does not change, but the list of known flaws does.

### Fixing what you did not declare

Do not add `log4j-core` as a direct dependency only to change the version. Say which version is worth for the whole tree:

```xml
<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>org.apache.logging.log4j</groupId>
            <artifactId>log4j-bom</artifactId>
            <version>2.25.5</version>
            <type>pom</type>
            <scope>import</scope>
        </dependency>
    </dependencies>
</dependencyManagement>
```

```
+- org.apache.logging.log4j:log4j-core:jar:2.25.5
```

The BOM keeps the modules of the same family on the same version. In Gradle, use `platform(...)` or `constraints`. When the library that brings the dependency is updated, remove the override: a forgotten one holds you to an old version.

### Is this file the right one?

A file was added to the `log4j-core` jar in the local repository. The jar remained valid:

| Maven | Result |
|---|---|
| default | **`BUILD SUCCESS`** |
| with trusted checksums | `BUILD FAILURE` |

By default, Maven compares the download with a checksum that comes from the **same server**, and does not check again what is already in the local repository. Whoever controls the server controls both. The defense is to keep the checksums in your Git repository. Record them once:

```bash
mvn compile \
  -Daether.artifactResolver.postProcessor.trustedChecksums=true \
  -Daether.artifactResolver.postProcessor.trustedChecksums.checksumAlgorithms=SHA-256 \
  -Daether.artifactResolver.postProcessor.trustedChecksums.record=true \
  -Daether.trustedChecksumsSource.summaryFile=true \
  -Daether.trustedChecksumsSource.summaryFile.basedir=$PWD/.mvn/checksums
```

And verify always, with `.mvn/maven.config`:

```
-Daether.artifactResolver.postProcessor.trustedChecksums=true
-Daether.artifactResolver.postProcessor.trustedChecksums.checksumAlgorithms=SHA-256
-Daether.artifactResolver.postProcessor.trustedChecksums.failIfMissing=true
-Daether.trustedChecksumsSource.summaryFile=true
-Daether.trustedChecksumsSource.summaryFile.basedir=${session.rootDirectory}/.mvn/checksums
```

This small project had 102 entries: the plugins count too, and they also run code.

In Gradle, it is built in:

```bash
gradle --write-verification-metadata sha256 build    # gradle/verification-metadata.xml
```

With a hash that does not match:

```
> Dependency verification failed for configuration ':compileClasspath'
  One artifact failed verification: log4j-core-2.26.1.jar
  This can indicate that a dependency has been compromised. Please carefully verify the checksums.
```

### Versions that do not change by themselves

`2.+` in Gradle, or a range in Maven, brings a new version without anyone approving it. Prefer exact versions. If you need ranges in Gradle, lock the result:

```kotlin
dependencyLocking { lockAllConfigurations() }
```

```bash
gradle dependencies --write-locks    # gradle.lockfile
```

```
org.apache.logging.log4j:log4j-core:2.26.1=compileClasspath,runtimeClasspath,...
```

## Trade-offs

- **The first checksum is an act of trust.** It records what came down that day. It protects against later changes, and not against a version that was already published with malicious code.
- **Verification costs maintenance.** Each update changes the checksum file. Without a bot that does it together with the version, people end up turning it off.
- **Update quickly or wait a little.** Quickly closes known flaws. Waiting a few days for ordinary versions gives time for a compromised package to be discovered. Do both: an immediate fix for security, and a wait for the rest.
- **An alert is not an exploit.** See first whether the dependency goes to production, and then whether the vulnerable code is reached. If you decide to ignore it, write the reason and a review date.
- **The best dependency is the one you do not have.** `mvn dependency:analyze` lists the ones declared and not used. Before adding one for a single function, see whether the JDK already has it.

## Documentation Links

- [Vulnerable Open Source Dependencies: Counting Those That Matter (Pashchenko et al., ESEM 2018)](https://arxiv.org/abs/1808.09753) - paper
- [Maven: Introduction to the Dependency Mechanism](https://maven.apache.org/guides/introduction/introduction-to-dependency-mechanism.html) - doc
- [Maven Resolver: Expected Checksums](https://maven.apache.org/resolver/expected-checksums.html) - doc
- [Gradle: Verifying Dependencies](https://docs.gradle.org/current/userguide/dependency_verification.html) - doc
- [CycloneDX](https://cyclonedx.org/) - doc
- [OSV-Scanner](https://google.github.io/osv-scanner/) - doc
