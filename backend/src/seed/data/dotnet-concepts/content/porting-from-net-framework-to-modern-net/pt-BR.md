---
version: 1.1
updatedAt: 2026-12-24
title: "Portando do .NET Framework para o .NET Moderno"
summary: "A migração compilou sem erros, e o programa quebrou ao rodar. O que não existe mais depois do .NET Framework, como cada falta aparece, e a ordem para migrar."
---
## Objective

Muitos sistemas ainda rodam no .NET Framework 4, que só existe no Windows. Migrar para o .NET moderno quase sempre é possível, mas compilar **não** prova que funciona. Peguei comandos antigos, compilei para o .NET 10 e rodei:

| Comando antigo | Compila? | Ao rodar |
|---|---|---|
| `AppDomain.CreateDomain` | Com um aviso | `PlatformNotSupportedException` |
| `Thread.Abort` | Com um aviso | `PlatformNotSupportedException` |
| `BinaryFormatter` | **Não compila** | |
| `BeginInvoke` de um delegate | **Sem nenhum aviso** | `PlatformNotSupportedException` |
| `Encoding.GetEncoding(1252)` | **Sem nenhum aviso** | `NotSupportedException` |

Os dois últimos são os perigosos. Esta lição mostra o que substitui cada coisa, e em que ordem migrar.

## Use Cases

- Estimar o trabalho de uma migração.
- Revisar uma que "já compila".
- Levar um sistema do Windows para o Linux.

## Deep Dive

Rodei tudo com .NET 10 em um Mac. Não consigo rodar o .NET Framework aqui, então o lado antigo vem da documentação.

### O que usar no lugar

| Antes | Agora |
|---|---|
| `AppDomain` para isolar | Outro processo, ou um container |
| `AppDomain` para carregar plugins | `AssemblyLoadContext` |
| Remoting | gRPC ou HTTP |
| `BinaryFormatter` | JSON |
| `BeginInvoke` | `Task.Run` e `await` |
| WCF no servidor | CoreWCF, ou gRPC |
| Web Forms | Não há substituto: reescreva, em Blazor ou Razor Pages |

### Dois que se resolvem em uma linha

Codificações antigas, como a Windows-1252, precisam ser registradas:

```csharp
Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
```

E o `ConfigurationManager` com `app.config` continua funcionando, com o pacote `System.Configuration.ConfigurationManager`.

### No Linux, há mais surpresas

Estes compilaram sem aviso, e falharam fora do Windows:

- `new Bitmap(10, 10)`, do `System.Drawing`. Use outra biblioteca de imagens.
- O registro do Windows (`Registry`).

Se uma parte é mesmo só para Windows, proteja com `OperatingSystem.IsWindows()`. E rode os testes no sistema onde ela vai ficar em produção.

### Pacotes antigos

Um pacote feito só para o .NET Framework ainda pode ser instalado, com o aviso `NU1701`. Ele funciona até usar algo que não existe mais. Procure antes uma versão mais nova do pacote.

### A ordem

1. Ainda no .NET Framework, suba para o 4.7.2 ou mais novo, e atualize os pacotes.
2. Converta os `.csproj` para o [formato novo](sdk-style-projects-msbuild-and-directory-build-props).
3. Comece pelas bibliotecas que não dependem de outras.
4. Enquanto os dois mundos convivem, compile para ambos: `<TargetFrameworks>net48;net10.0</TargetFrameworks>`.
5. Deixe a aplicação para o fim.

Para um site grande, não migre tudo de uma vez. Ponha o novo na frente do antigo, e passe uma página de cada vez.

## Trade-offs

- **Aos poucos custa mais, e arrisca menos**: por um tempo, há dois sistemas para cuidar, com login e sessões nos dois.
- **O `netstandard2.0` esconde problemas**: a biblioteca compila para os dois lados, e pode falhar em um só.
- **Os testes vêm antes**: sem eles, você só descobre as duas últimas linhas da tabela em produção.
- **As ferramentas ajudam, e não resolvem**: a Microsoft hoje recomenda o agente de modernização do GitHub Copilot. Não o testei.

## Documentation Links

- [Upgrade .NET apps overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/porting/) (doc)
- [Port from .NET Framework to .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/porting/framework-overview) (doc)
- [.NET Framework technologies unavailable on .NET 6+, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/porting/net-framework-tech-unavailable) (doc)
- [Analyze dependencies to port code, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/porting/third-party-deps) (doc)
- [Platform compatibility analyzer, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/analyzers/platform-compat-analyzer) (doc)
- [Use the Windows Compatibility Pack to port code, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/porting/windows-compat-pack) (doc)
- [Migrate from ASP.NET Framework to ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/migration/fx-to-core/) (doc)
