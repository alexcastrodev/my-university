---
version: 1.2
updatedAt: 2026-12-24
title: "O Ciclo de Suporte do .NET e a Escolha do Target"
summary: "O .NET 8 e o .NET 9 perderam o suporte no mesmo dia, em novembro de 2026. Até quando cada versão recebe correções de segurança, e qual escolher para um projeto novo."
---
## Objective

Cada versão do .NET tem uma data de fim. Depois dela, o programa continua rodando, mas as correções de segurança param. Esta é a situação em dezembro de 2026:

| Versão | Tipo | Fim do suporte |
|---|---|---|
| .NET 11 | STS | 14 de novembro de 2028 |
| .NET 10 | LTS | 14 de novembro de 2028 |
| .NET 9 | STS | **Acabou** em 10 de novembro de 2026 |
| .NET 8 | LTS | **Acabou** em 10 de novembro de 2026 |

Para um projeto novo, escolha o 10 ou o 11. Os dois acabam no mesmo dia. Esta lição explica essas siglas, como fazer o time todo compilar com a mesma versão, e por que um programa se recusa a subir em outra máquina.

## Use Cases

- Escolher a versão de um projeto novo.
- Planejar quando sair do .NET 8 ou 9.
- Resolver o "na minha máquina compila, mas no servidor não".

## Deep Dive

As datas vieram da [lista oficial](https://github.com/dotnet/core/blob/main/release-notes/releases-index.json), lida em dezembro de 2026. Elas podem mudar: confira lá antes de um plano.

### LTS e STS

Uma versão nova sai todo novembro, alternando:

| Tipo | Suporte | Qualidade |
|---|---|---|
| **LTS** (longo) | 3 anos | A mesma |
| **STS** (padrão) | 2 anos | A mesma |

Como uma STS sai um ano depois de uma LTS, as duas acabam juntas. Então, escolher a STS não significa mais ter menos tempo.

Você também precisa ter a última correção. Um servidor com `10.0.0`, quando já existe a `10.0.16`, não está coberto. Nos últimos 6 meses de cada versão, só chegam correções de segurança.

### SDK e runtime são duas coisas

| | Serve para | Exemplo |
|---|---|---|
| **SDK** | Compilar | `10.0.405` |
| **Runtime** | Rodar | `10.0.16` |

```bash
dotnet --list-sdks
dotnet --list-runtimes
```

Um SDK novo também compila para versões antigas. Quando o alvo já não tem suporte, ele avisa: `warning NETSDK1138: The target framework 'net7.0' is out of support`.

### O mesmo SDK para o time todo

Sem configuração, vale o SDK mais novo de cada máquina. Um arquivo `global.json` na raiz do repositório resolve:

```json
{
  "sdk": {
    "version": "9.0.300",
    "rollForward": "latestPatch"
  }
}
```

Com os SDKs 9.0.307 e 10.0.100 instalados, foi isto que obtive:

| Pedido | `rollForward` | Usado |
|---|---|---|
| `9.0.300` | `latestPatch` | 9.0.307 |
| `9.0.100` | `latestFeature` | 9.0.307 |
| `9.0.400` | `latestFeature` | Erro: não há nenhum |
| `8.0.100` | `latestMajor` | 10.0.100 |

O `latestFeature` é um bom padrão: define um mínimo, e aceita as correções.

### Por que o programa não sobe

Ao subir, o .NET procura um runtime da **mesma versão principal**. Rodei o mesmo programa:

| Situação | Resultado |
|---|---|
| Feito para o 8, com o 8 instalado | Roda no 8.0.34 |
| Feito para o 7, sem o 7 instalado | `You must install or update .NET` |
| Feito para o 8, com `DOTNET_ROLL_FORWARD=LatestMajor` | Roda no 10.0.0 |

A última opção existe para emergências. Entre versões principais, o comportamento pode mudar, então teste.

### Em containers

| Tag | O que faz |
|---|---|
| `aspnet:10.0` | Sempre a última correção, quando você reconstrói |
| `aspnet:10.0.16` | Sempre a mesma |

## Trade-offs

- **Trocar todo ano ou a cada dois**: com STS você recebe as novidades antes, mas atualiza todo ano.
- **Um `global.json` rígido demais atrapalha**: com `disable`, quem tem outra versão não compila nada.
- **Uma tag fixa precisa de alguém que a atualize**: use o Dependabot ou o Renovate. Sem isso, ela para de receber correções.
- **Para bibliotecas, a regra é outra**: mire na versão mais antiga que os seus usuários ainda têm.

## Documentation Links

- [.NET and .NET Core official support policy](https://dotnet.microsoft.com/en-us/platform/support/policy/dotnet-core) (doc)
- [.NET releases, patches, and support, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/releases-and-support) (doc)
- [Select which .NET version to use, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/versions/selection) (doc)
- [global.json overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/global-json) (doc)
- [.NET container images, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/docker/container-images) (doc)
