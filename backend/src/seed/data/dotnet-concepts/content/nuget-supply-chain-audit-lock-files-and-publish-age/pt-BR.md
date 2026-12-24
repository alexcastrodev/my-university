---
version: 1.1
updatedAt: 2026-12-24
title: "Cadeia de suprimentos do NuGet: audit, lock file e idade mínima de publicação"
summary: "Configurei o NuGet para recusar pacotes novos demais, e o SDK 10 ignorou sem nenhum aviso. Quatro proteções contra pacotes perigosos, e o que cada uma deixa passar."
---
## Objective

Cada pacote que você instala é código de um estranho, rodando no seu servidor. Quando um pacote popular é invadido, alguém costuma perceber em poucos dias. Então o .NET 11 trouxe uma ideia simples: **não aceitar pacotes novos demais**.

Testei a mesma configuração em dois SDKs. Para ver o efeito sem esperar, usei uma idade exagerada:

| SDK | `dotnet package add Newtonsoft.Json` escolheu |
|---|---|
| 11.0.101 | 13.0.3, a antiga, como pedido |
| 10.0.405 | 13.0.4, a mais nova: **ignorou a configuração, sem nenhum aviso** |

Esta lição mostra quatro proteções, e o que cada uma não vê.

## Use Cases

- Parar o build quando um pacote tem uma falha grave.
- Garantir que o servidor recebe os mesmos arquivos que você testou.
- Diminuir o risco de instalar um pacote invadido ontem.

## Deep Dive

Rodei tudo nos SDKs 10.0.405 e 11.0.101.

| Proteção | Evita | Não evita |
|---|---|---|
| Auditoria | Pacotes com uma falha **conhecida** | Uma falha que ninguém descobriu |
| Arquivo de lock | Um pacote que mudou desde a última vez | A primeira vez |
| [Mapa de fontes](central-package-management-and-package-source-mapping) | Um pacote da fonte errada | Um pacote ruim na fonte certa |
| Idade mínima | Um pacote novo demais | Uma versão que você escreveu à mão |

Nenhuma basta sozinha. As duas primeiras valem a pena em todo projeto:

```xml
<PropertyGroup>
  <RestorePackagesWithLockFile>true</RestorePackagesWithLockFile>
  <WarningsAsErrors>$(WarningsAsErrors);NU1903;NU1904</WarningsAsErrors>
</PropertyGroup>
```

### 1. Auditoria

Já vem ligada. Ao restaurar, ela avisa, até sobre pacotes que vieram com outros:

```text
warning NU1903: Package 'Microsoft.Extensions.Caching.Memory' 8.0.0 has a known high severity vulnerability
```

Mas um aviso não para nada. Com o `WarningsAsErrors`, ele virou erro. Os códigos vão de `NU1901` (baixa) a `NU1904` (crítica).

Cuidado com uma armadilha: o comando abaixo mostra as falhas, e termina **com sucesso** (código 0). Ele não serve para parar o pipeline.

```bash
dotnet list package --vulnerable --include-transitive
```

Se ainda não há correção, aceite só aquela falha, com um motivo e uma data:

```xml
<!-- ainda sem correção, rever em 2027-02-01 -->
<ItemGroup>
  <NuGetAuditSuppress Include="https://github.com/advisories/GHSA-qj66-m88j-hmgj" />
</ItemGroup>
```

### 2. Arquivo de lock

O `packages.lock.json` guarda a assinatura de cada arquivo. Faça commit dele, e no pipeline:

```bash
dotnet restore --locked-mode
```

| Erro | O que significa |
|---|---|
| `NU1004` | Alguém mudou uma versão e não atualizou o arquivo |
| `NU1403` | **Mesma versão, conteúdo diferente.** Pare e investigue |

Mudei uma assinatura à mão, e o segundo erro apareceu, mesmo com o pacote já na máquina.

### 3. Idade mínima (.NET 11)

No `nuget.config`, para 3 dias:

```xml
<packageSources>
  <clear />
  <add key="nuget.org" value="https://api.nuget.org/v3/index.json" minPublishAgeHours="72" />
</packageSources>
<minPublishAgeExceptions>
  <package pattern="Contoso.*" />
</minPublishAgeExceptions>
```

O que vi no SDK 11:

| Situação | Resultado |
|---|---|
| `package add`, sem versão | Escolhe uma velha o bastante |
| `package add --version 13.0.4` | Aceita: você pediu |
| `dotnet restore` | **Não confere a idade** |
| `Version="13.0.*"` | Erro `NU1020`: não funcionam juntos |

Ou seja, ela protege o momento da **escolha**. E como o SDK 10 ignora o atributo, fixe o SDK do time com o [global.json](dotnet-support-lifecycle-and-choosing-a-target).

## Trade-offs

- **Parar por uma falha pode travar uma correção urgente**: uma falha publicada hoje para todos os builds. Combine quem pode aceitá-la, e por quanto tempo.
- **Esperar 3 dias também atrasa as boas correções**: para uma falha grave, peça a versão à mão.
- **O arquivo de lock dá trabalho nas revisões**: olhe-o como código. É ali que aparece um pacote estranho.
- **Menos pacotes é a melhor proteção**: antes de adicionar um, veja se o .NET já não faz.

## Lab

Neste lab você recebe `SupplyChain` com **métodos vazios** (`NotImplementedException`). Sua tarefa é escrever as propriedades de projeto para audit e lock file, um `nuget.config` com idade mínima de publicação e source mapping, e as regras por trás da escolha de versão, dos códigos de audit e do restore locked. A ideia central é que cada defesa é uma regra pequena e verificável, e que as armadilhas estão nos detalhes: um item que parece propriedade, uma seção vazia que mesmo assim precisa ser escrita, e dois erros diferentes para dois tipos diferentes de deriva.

**O cenário**

Nada baixa pacote. Os testes escrevem o texto do seu projeto numa pasta temporária e deixam o `dotnet msbuild -getProperty -getItem` avaliá-lo (sem restore, sem rede), leem o seu `nuget.config` como XML e rodam as regras puras sobre dados em memória.

- `ProjectFile`: configurações de audit e lock file.
- `NuGetConfig`: fontes, idade, exceções e mapeamento.
- `PickLatest`, `CheckFloating`: as regras de idade.
- `Audit`: advisories para códigos de aviso.
- `VerifyLock`: verificações do restore locked.

**O que você vai fazer, passo a passo**

1. **Escrever o arquivo de projeto (TODO-00).** `NuGetAuditMode`, `NuGetAuditLevel`, as propriedades do lock file e `WarningsAsErrors` para `NU1901` a `NU1904`. A supressão é um item.
2. **Escrever o nuget.config (TODO-01).** `minPublishAgeHours` só nas fontes que têm idade, a seção de exceções sempre (mesmo vazia) e o source mapping.
3. **Escolher uma versão com idade (TODO-02).** A maior versão estável que atingiu a idade, limite inclusivo, comparada numericamente. Nada elegível devolve `null`.
4. **Rejeitar versões flutuantes (TODO-03).** `NU1020` quando há idade e o pacote não é exceção.
5. **Audit (TODO-04).** Casar por ID e versão, respeitar `direct` versus `all`, o nível mínimo e a supressão, e mapear a severidade para `NU1901` a `NU1904`.
6. **Verificar o lock (TODO-05).** `NU1004` quando o conjunto de dependências ou uma versão mudou, `NU1403` quando só um hash difere.

**Como você sabe que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar por que `NuGetAuditSuppress` como propriedade não faz nada, por que o restore não impõe a idade e qual dos dois, `NU1004` ou `NU1403`, é o sinal de cadeia de suprimentos.

**Desafios opcionais**

- **TODO-06:** com o SDK do .NET 11, configure `--min-publish-age-hours 15000` no nuget.org numa pasta descartável e rode `dotnet package add Newtonsoft.Json`. Qual versão é escolhida, e qual seria sem a idade?
- **TODO-07:** restaure `Microsoft.EntityFrameworkCore` 8.0.0 com `NuGetAuditMode` `all` e depois `direct`, então fixe o pacote transitivo vulnerável com o Central Package Management e restaure de novo.

**Pré-requisitos:** C# e LINQ básicos, a ideia de `PackageReference`, `nuget.config` e `packages.lock.json`, e o .NET 10 SDK. Os desafios opcionais precisam do SDK do .NET 11 e do nuget.org.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Os métodos lançam `NotImplementedException` e cada `TODO-NN` está num comentário, então os testes vermelhos são o seu checklist.

## Documentation Links

- [Minimum package publish age, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/consume-packages/minimum-package-publish-age) (doc)
- [Auditing packages for security vulnerabilities, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/auditing-packages) (doc)
- [Best practices for a secure software supply chain, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/concepts/security-best-practices) (doc)
- [Restore doesn't search the global packages folder for a higher package version, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/compatibility/sdk/11/restore-global-packages-folder-version-search) (doc)
- [Package Source Mapping, Microsoft Learn](https://learn.microsoft.com/en-us/nuget/consume-packages/package-source-mapping) (doc)
- [dotnet nuget verify, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-nuget-verify) (doc)
