---
version: 1.2
updatedAt: 2026-12-24
---
## Objective

I put the same application in four images of Microsoft, and asked each one three questions:

| Base image | Size | Runs as | `1234.5` in reais | Has a shell? |
|---|---|---|---|---|
| `aspnet:10.0` | 370 MB | **root** | R$ 1.234,50 | Yes |
| `10.0-alpine` | 194 MB | **root** | **`CultureNotFoundException`** | Yes |
| `10.0-noble-chiseled` | 185 MB | app | **`CultureNotFoundException`** | No |
| `10.0-noble-chiseled-extra` | 242 MB | app | R$ 1.234,50 | No |

It is the same code. The base image decides the size, the security and even how the numbers are written.

This lesson shows how to choose, and two ways to create the image.

## Use Cases

- Putting an API in Kubernetes or in any cloud.
- Reducing the size and the risk of an image that already exists.
- Creating an image on a machine without Docker.

## Deep Dive

I built and ran the four on Linux arm64, with Dockerfiles that only changed the base.

### Which image to use?

- **`noble-chiseled-extra`** is my default choice: small, without root, and with languages and time zones.
- **`noble-chiseled`** if you do not use languages nor time zones. In it, `America/Sao_Paulo` also gives an error.
- **`aspnet:10.0`** if you need to install programs of the system.

"Chiseled" means an Ubuntu with only the indispensable. As there is no shell, whoever invades has fewer tools. And you also do not enter it with `docker exec`.

### Way 1: without a Dockerfile

.NET creates the image on its own:

```bash
dotnet publish -t:PublishContainer -r linux-x64
```

```xml
<PropertyGroup>
  <ContainerFamily>noble-chiseled</ContainerFamily>
  <ContainerRepository>shop/orders-api</ContainerRepository>
  <ContainerImageTags>1.4.0;latest</ContainerImageTags>
</PropertyGroup>
```

It already comes without root. And it looks at your project: with the current SDKs, I asked for `noble-chiseled` and it chose the **`-extra`**, with languages. To receive the smaller one, say that you do not need them: `<InvariantGlobalization>true</InvariantGlobalization>`.

It does not even need Docker, if you save it to a file with `-p:ContainerArchiveOutputPath=image.tar.gz`, or send it directly with `-p:ContainerRegistry=...`.

### Way 2: with a Dockerfile

```dockerfile
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY hello.csproj .
RUN dotnet restore
COPY . .
RUN dotnet publish --no-restore -o /app

FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble-chiseled-extra
WORKDIR /app
COPY --from=build /app .
USER $APP_UID
ENTRYPOINT ["dotnet", "hello.dll"]
```

Three details:

- **Copy the `.csproj` before the rest.** This way, changing the code does not download the packages again.
- **`USER $APP_UID`** takes away root. In the chiseled ones it is already so, but in `aspnet:10.0` and in Alpine you need this line.
- Create a `.dockerignore` with `**/bin/` and `**/obj/`.

### Careful with the processor

The image is born for the processor of **your** machine. On a Mac with an Apple chip, it was `arm64`, and does not run on a common server. Use `-r linux-x64`, or create both:

```xml
<RuntimeIdentifiers>linux-x64;linux-arm64</RuntimeIdentifiers>
<ContainerRuntimeIdentifiers>linux-x64;linux-arm64</ContainerRuntimeIdentifiers>
```

### The same image, always

In SDK 11, fixing a date makes the same code generate the same image:

```bash
SOURCE_DATE_EPOCH=$(git log -1 --pretty=%ct) dotnet publish -t:PublishContainer
```

Built twice, it gave the same identifier. In SDK 10, two different ones: it ignores the variable.

## Trade-offs

- **Without a Dockerfile is simpler**, and does not let you run commands inside the image. If you need `apt-get`, use a Dockerfile.
- **Without a shell is safer, and more difficult to investigate**: prepare logs and [diagnostics](diagnosing-production-with-dotnet-trace-dump-and-gcdump) beforehand.
- **`10.0` changes when a correction comes out**: this is good. Rebuild the image every week, even without changing the code.
- **Do not write in the folder of the application**: use `/tmp` or a volume.

## Documentation Links

- [Containerize an app with dotnet publish, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/containers/sdk-publish) (doc)
- [Containerize a .NET app reference, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/containers/publish-configuration) (doc)
- [.NET container images, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/docker/container-images) (doc)
- [What's new in the SDK and tooling for .NET 11: container updates, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/sdk) (doc)
- [SOURCE_DATE_EPOCH specification, Reproducible Builds](https://reproducible-builds.org/docs/source-date-epoch/) (doc)
- [Introduction to Docker, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/docker/introduction) (doc)
- [Globalization config settings, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/runtime-config/globalization) (doc)
