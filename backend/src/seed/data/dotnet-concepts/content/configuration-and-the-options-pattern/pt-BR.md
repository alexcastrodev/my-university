---
version: 1.3
updatedAt: 2026-12-24
title: "Configuração e o Options Pattern"
summary: "Mudei o arquivo, e a aplicação continuou usando o valor antigo. De onde vêm as configurações de uma aplicação .NET, qual ganha, e como descobrir uma errada antes do primeiro cliente."
---
## Objective

O tamanho da página estava em vários lugares. Qual vale? Acrescentei um de cada vez:

| Acrescentei | `PageSize` |
|---|---|
| `appsettings.json`, com 10 | 10 |
| `appsettings.Development.json`, com 11 | 11 |
| A variável `Store__PageSize=12` | **12** |

O último lido ganha. Isso permite que o mesmo programa rode na sua máquina e em produção, mudando só o que está fora dele.

Esta lição mostra a ordem, como ler os valores com segurança, e onde guardar senhas.

## Use Cases

- Usar um banco na sua máquina e outro em produção.
- Mudar um valor em um contêiner sem construir de novo.
- Não pôr senhas no Git.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### A ordem

1. `appsettings.json`
2. `appsettings.{Ambiente}.json`
3. User secrets, só em `Development`
4. Variáveis de ambiente
5. Linha de comando

O mais baixo da lista ganha. O ambiente vem de `ASPNETCORE_ENVIRONMENT`, e sem ela o valor é `Production`.

Nas variáveis, `:` vira `__` (dois sublinhados):

```bash
export ConnectionStrings__Store="Host=db;Database=store"
dotnet Shop.dll
```

### Qual ganhou?

Se a aplicação "ignora" a sua mudança, pergunte a ela de onde veio o valor:

```csharp
Console.WriteLine(app.Configuration.GetDebugView());
```

```text
PageSize=12 (EnvironmentVariablesConfigurationProvider)
```

Não deixe isso em uma rota: ele mostra as senhas.

### Lendo para uma classe

Ler por texto é perigoso. `GetValue<int>("Nope")`, com um nome que não existe, deu **0**, sem erro. Prefira uma classe:

```csharp
public class StoreOptions
{
    [Required] public string? Name { get; set; }
    [Range(1, 100)] public int PageSize { get; set; } = 20;
}

builder.Services.AddOptions<StoreOptions>()
    .BindConfiguration("Store")
    .ValidateDataAnnotations()
    .ValidateOnStart();
```

Com o `ValidateOnStart`, um valor errado não deixa a aplicação abrir. Pus 500 no tamanho da página:

```text
OptionsValidationException: DataAnnotation validation failed for 'StoreOptions' members:
'PageSize' with the error: 'The field PageSize must be between 1 and 100.'
```

É muito melhor do que descobrir no primeiro cliente.

### Recebendo no seu código

```csharp
app.MapGet("/info", (IOptions<StoreOptions> options) => options.Value.Name);
```

Há três jeitos. Mudei o arquivo com a aplicação rodando. No meu contêiner, a mudança levou até 8 segundos para ser percebida:

| Tipo | Valor depois da mudança |
|---|---|
| `IOptions<T>` | **O antigo**, até reiniciar |
| `IOptionsSnapshot<T>` | O novo, na próxima requisição |
| `IOptionsMonitor<T>` | O novo, e também funciona em singletons |

Use `IOptions<T>`, a não ser que você precise mudar sem reiniciar.

### Senhas

Nunca no `appsettings.json`, porque ele vai para o Git. Na sua máquina:

```bash
dotnet user-secrets init
dotnet user-secrets set "Payments:ApiKey" "test-key"
```

Elas ficam na pasta do seu usuário, fora do projeto, e sem criptografia. Em produção, use o ambiente ou um cofre, como o Azure Key Vault ou os Secrets do Kubernetes.

## Trade-offs

- **Uma variável vazia também ganha**: com `Timeout=` no ambiente, o 30 do arquivo virou um texto vazio. Para usar o do arquivo, remova a variável.
- **Muitos arquivos por ambiente confundem.** Deixe os valores comuns no JSON, e o que muda em cada lugar em variáveis.
- **Variáveis de ambiente podem aparecer em relatórios de erro e na lista de processos.** Para senhas muito sensíveis, use um cofre.

## Lab

Neste lab você recebe uma biblioteca com três pontos vazios de configuração: montar o `IConfiguration` a partir de várias fontes, ler uma connection string obrigatória com segurança e ligar uma seção a uma classe de opções tipada validada na inicialização. O seu trabalho é implementar os três. A ideia central é sentir que a configuração é uma pilha de fontes em que a última vence, e que uma configuração faltando ou fora da faixa deve derrubar a aplicação no startup, e não na primeira vez que alguém usar o valor.

**O cenário**

`AppConfiguration.Build` deve se comportar como `WebApplication.CreateBuilder`: um arquivo base, um arquivo opcional de ambiente, variáveis de ambiente e a linha de comando, cada um sobrescrevendo o anterior. Os testes montam a configuração a partir de streams JSON em memória e sobem um host de verdade, então a falha acontece onde aconteceria em produção.

- `AppConfiguration.cs`: `Build(baseJson, environmentJson, args)`, a constante de prefixo `GSLAB_` das variáveis de ambiente e a extensão `GetRequiredConnectionString`.
- `StoreOptions.cs`: a classe de opções da seção `Store`, com `Name` obrigatório e `PageSize` de 1 a 100 (padrão 20).
- `StoreOptionsRegistration.cs`: o método `AddStoreOptions`, ainda vazio.

**O que você vai fazer, passo a passo**

1. **Montar as fontes na ordem certa (TODO-00).** Em `Build`, adicione, em precedência crescente: o JSON base, o JSON de ambiente (quando não for nulo), as variáveis de ambiente com o prefixo `GSLAB_` e os argumentos de linha de comando. Uma fonte posterior sobrescreve uma anterior para a mesma chave.
2. **Falhar com uma mensagem útil (TODO-01).** Em `GetRequiredConnectionString`, devolva a connection string pelo nome e, se faltar, lance `InvalidOperationException` com uma mensagem que contenha o nome, em vez de devolver `null`.
3. **Registrar as opções com validação no startup (TODO-02).** Em `AddStoreOptions`, registre `StoreOptions` ligado à seção `Store`, valide as data annotations e faça a checagem rodar quando o host inicia (não no primeiro uso). Assim um `Name` ausente ou um `PageSize` de 500 impede o host de subir, com `OptionsValidationException`.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar a ordem de precedência das quatro fontes, por que o `PageSize` volta ao padrão 20 quando a chave não existe e por que validar no startup é melhor do que descobrir o erro em tempo de requisição.

**Desafios opcionais**

- **TODO-03:** imprima `((IConfigurationRoot)configuration).GetDebugView()` num teste e descubra qual provider forneceu cada chave.
- **TODO-04:** troque `IOptions<StoreOptions>` por `IOptionsMonitor<StoreOptions>` num teste e mude a fonte em memória. O que cada interface devolve depois?

**Pré-requisitos:** noções de `IConfiguration` e JSON, injeção de dependência (`IServiceCollection`) e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. No estado inicial os métodos lançam `NotImplementedException` e os testes falham, com os TODOs marcados em comentário em cada arquivo.

## Documentation Links

- [Configuration in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/configuration/) (doc)
- [Options pattern in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/configuration/options) (doc)
- [Use multiple environments in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/environments) (doc)
- [Safe storage of app secrets in development, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/app-secrets) (doc)
- [Options pattern in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/options) (doc)
