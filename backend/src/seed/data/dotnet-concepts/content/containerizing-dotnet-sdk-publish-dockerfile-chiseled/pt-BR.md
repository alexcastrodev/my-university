---
version: 1.2
updatedAt: 2026-12-24
title: "Containerizando .NET: dotnet publish, Dockerfile e imagens chiseled"
summary: "A mesma aplicação, em quatro imagens. Em uma ela rodou como administrador, e em outra não sabia escrever R$. Como pôr o .NET em um contêiner, com ou sem Dockerfile."
---
## Objective

Pus a mesma aplicação em quatro imagens da Microsoft, e fiz três perguntas a cada uma:

| Imagem base | Tamanho | Roda como | `1234.5` em reais | Tem shell? |
|---|---|---|---|---|
| `aspnet:10.0` | 370 MB | **root** | R$ 1.234,50 | Sim |
| `10.0-alpine` | 194 MB | **root** | **`CultureNotFoundException`** | Sim |
| `10.0-noble-chiseled` | 185 MB | app | **`CultureNotFoundException`** | Não |
| `10.0-noble-chiseled-extra` | 242 MB | app | R$ 1.234,50 | Não |

É o mesmo código. A imagem base decide o tamanho, a segurança e até como os números são escritos.

Esta lição mostra como escolher, e dois jeitos de criar a imagem.

## Use Cases

- Pôr uma API no Kubernetes ou em qualquer nuvem.
- Diminuir o tamanho e o risco de uma imagem que já existe.
- Criar uma imagem em uma máquina sem Docker.

## Deep Dive

Construí e rodei as quatro no Linux arm64, com Dockerfiles que só mudavam a base.

### Qual imagem usar?

- A **`noble-chiseled-extra`** é a minha escolha padrão: pequena, sem root, e com idiomas e fusos horários.
- A **`noble-chiseled`**, se você não usa idiomas nem fusos. Nela, `America/Sao_Paulo` também dá erro.
- A **`aspnet:10.0`**, se você precisa instalar programas do sistema.

"Chiseled" quer dizer um Ubuntu só com o indispensável. Como não há shell, quem invade tem menos ferramentas. E você também não entra nela com `docker exec`.

### Jeito 1: sem Dockerfile

O .NET cria a imagem sozinho:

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

Ela já vem sem root. E ele olha o seu projeto: com os SDKs atuais, pedi `noble-chiseled` e ele escolheu a **`-extra`**, com idiomas. Para receber a menor, diga que não precisa deles: `<InvariantGlobalization>true</InvariantGlobalization>`.

Ele nem precisa do Docker, se você grava em um arquivo com `-p:ContainerArchiveOutputPath=image.tar.gz`, ou manda direto com `-p:ContainerRegistry=...`.

### Jeito 2: com Dockerfile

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

Três detalhes:

- **Copie o `.csproj` antes do resto.** Assim, mudar o código não baixa os pacotes de novo.
- **`USER $APP_UID`** tira o root. Nas chiseled já é assim, mas na `aspnet:10.0` e na Alpine você precisa dessa linha.
- Crie um `.dockerignore` com `**/bin/` e `**/obj/`.

### Cuidado com o processador

A imagem nasce para o processador da **sua** máquina. Em um Mac com chip da Apple, foi `arm64`, e não roda em um servidor comum. Use `-r linux-x64`, ou crie as duas:

```xml
<RuntimeIdentifiers>linux-x64;linux-arm64</RuntimeIdentifiers>
<ContainerRuntimeIdentifiers>linux-x64;linux-arm64</ContainerRuntimeIdentifiers>
```

### A mesma imagem, sempre

No SDK 11, fixar uma data faz o mesmo código gerar a mesma imagem:

```bash
SOURCE_DATE_EPOCH=$(git log -1 --pretty=%ct) dotnet publish -t:PublishContainer
```

Construída duas vezes, deu o mesmo identificador. No SDK 10, dois diferentes: ele ignora a variável.

## Trade-offs

- **Sem Dockerfile é mais simples**, e não deixa você rodar comandos dentro da imagem. Se precisa de `apt-get`, use um Dockerfile.
- **Sem shell é mais seguro, e mais difícil de investigar**: prepare logs e [diagnóstico](diagnosing-production-with-dotnet-trace-dump-and-gcdump) antes.
- **A `10.0` muda quando sai uma correção**: isso é bom. Reconstrua a imagem toda semana, mesmo sem mudar o código.
- **Não escreva na pasta da aplicação**: use `/tmp` ou um volume.

## Documentation Links

- [Containerize an app with dotnet publish, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/containers/sdk-publish) (doc)
- [Containerize a .NET app reference, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/containers/publish-configuration) (doc)
- [.NET container images, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/docker/container-images) (doc)
- [What's new in the SDK and tooling for .NET 11: container updates, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-11/sdk) (doc)
- [SOURCE_DATE_EPOCH specification, Reproducible Builds](https://reproducible-builds.org/docs/source-date-epoch/) (doc)
- [Introduction to Docker, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/docker/introduction) (doc)
- [Globalization config settings, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/runtime-config/globalization) (doc)
