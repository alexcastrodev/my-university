---
version: 1.2
updatedAt: 2026-12-24
title: "File-Based Apps: Rodando um Único Arquivo .cs (.NET 10)"
summary: "Um arquivo C# que roda sozinho, sem projeto: dotnet run hello.cs. Como usar no lugar de um script, e a configuração escondida que quebra JSON, Dapper e EF Core."
---
## Objective

Desde o .NET 10, basta um arquivo:

```csharp
Console.WriteLine("hello " + args.Length);
```

```text
$ dotnet run hello.cs -- a b
hello 2
```

Não há `.csproj` nem `Main`. A primeira vez levou 2 segundos aqui, e as seguintes 0,15, porque o resultado fica guardado.

Mas há uma armadilha. Este outro arquivo, tão simples quanto, **quebra ao rodar**:

```csharp
using System.Text.Json;
Console.WriteLine(JsonSerializer.Serialize(new Point(1, 2)));
record Point(int X, int Y);
```

```text
InvalidOperationException: Reflection-based serialization has been disabled
```

Esta lição mostra como usar, e como evitar isso.

## Use Cases

- Trocar um script Bash ou Python por C#.
- Experimentar um pacote em um minuto.
- Fazer uma pequena ferramenta de linha de comando.

## Deep Dive

Rodei tudo com o SDK 10.0.100, e também nos containers dos SDKs 10.0.405 e 11.0.101 quando digo.

### As configurações vão no próprio arquivo

```csharp
#!/usr/bin/env -S dotnet --
#:property PublishAot=false
#:package Humanizer@2.14.1
using Humanizer;

Console.WriteLine(TimeSpan.FromMinutes(90).Humanize(precision: 2));   // 1 hour, 30 minutes
```

| Linha | Serve para |
|---|---|
| `#:package Nome@Versão` | Usar um pacote NuGet |
| `#:property Nome=Valor` | Uma configuração do projeto |
| `#:sdk Microsoft.NET.Sdk.Web` | Fazer uma API |
| `#:project caminho` | Usar outro projeto |
| `#:include outro.cs` | Usar outro arquivo |

Elas ficam no topo, antes do código.

### A armadilha: `PublishAot`

Esses arquivos já vêm prontos para virar um programa nativo (AOT). Isso **desliga** as partes do .NET que criam código enquanto rodam. E muitas bibliotecas precisam delas:

| | Por padrão | Com `PublishAot=false` |
|---|---|---|
| JSON comum | Erro | `{"X":1,"Y":2}` |
| Dapper | Erro | Funciona |
| EF Core | Erro | Funciona |

Então, a não ser que você queira um programa nativo, ponha isto como primeira linha:

```csharp
#:property PublishAot=false
```

Os avisos `IL2026` e `IL3050` ao compilar são o sinal de que você precisa dela.

### Rodando como um comando

No Linux e no Mac, com a primeira linha `#!`:

```bash
chmod +x hello.cs
./hello.cs ana
```

### Criando um programa sem o .NET instalado

```bash
dotnet publish hello.cs
```

Saiu um programa nativo de 1,2 MB, em 3 segundos. Ele começa em cerca de 10 ms, contra 150 ms do `dotnet run`. Aqui a configuração do AOT precisa estar ligada.

### Mais de um arquivo

Depende do SDK. O `#:include greeter.cs` foi recusado pelo 10.0.100, e funcionou no 10.0.405 e no 11.0.101. Atualize o seu antes de usar.

### Quando crescer

```bash
dotnet project convert hello.cs
```

Ele cria uma pasta com um projeto normal, e não apaga o seu arquivo. Faça isso quando precisar de testes ou de uma solution.

## Trade-offs

- **Deixe os scripts em uma pasta só deles**: se houver um `.csproj` ao lado, o `dotnet run` roda o projeto, e não o seu arquivo.
- **Não dê ao arquivo o nome de um pacote**: um `dapper.cs` que usa o Dapper não compilou, com `NU1108: Cycle detected`.
- **Ele herda configurações das pastas acima**, como o `Directory.Build.props`. Se algo estranho acontecer, olhe lá.
- **A outra máquina precisa do SDK**: e não só do runtime. Se ela não tem, mande o programa nativo.
- **Não é para sistemas grandes**: o ideal é um arquivo, com um trabalho.

## Lab

Neste lab você aprende a escrever programas C# que vivem em um único arquivo `.cs` e rodam com `dotnet run app.cs`, sem arquivo de projeto. Você recebe a classe `Apps` com cinco métodos que lançam `NotImplementedException`; cada um deve devolver o texto de um programa de arquivo único. Os testes salvam esse texto como `app.cs` numa pasta temporária e rodam o SDK de verdade. A ideia central é sentir o que o SDK faz por você (gera um projeto implícito) e o que ele esconde por padrão (por exemplo, que esse projeto mira Native AOT).

**O cenário**

O problema é escrever scripts C# pequenos sem cerimônia de projeto.

- `src/FileBasedAppsLab/Apps.cs`: cinco métodos (`HelloApp`, `AppWithArgs`, `AppWithProperty`, `ShebangApp`, `AppWithCompileError`) que retornam código-fonte como string. Raw string literals (`"""`) deixam o texto legível.
- `FileBasedAppTests.cs`: salva o texto como `app.cs`, executa `dotnet run app.cs` como processo filho e confere saída e código de saída.

Cada teste inicia o SDK, então leva alguns segundos (a suíte toda leva de 5 a 60 segundos, e a primeira execução na máquina é a mais lenta). O lab nunca usa `#:package`, porque isso exigiria NuGet.

**O que você vai fazer, passo a passo**

1. **Hello sem projeto (TODO-00).** Em `HelloApp`, devolva um programa só de top-level statements que imprime exatamente `hello from a file-based app`. Sem `Main`, sem `.csproj`.
2. **Argumentos e código de saída (TODO-01).** Em `AppWithArgs`, use a variável implícita `args`: imprima os argumentos separados por `,` e retorne `args.Length` como exit code. O teste passa os argumentos depois de `--`.
3. **Diretiva de propriedade (TODO-02).** Em `AppWithProperty`, comece com `#:property PublishAot=false` e imprima `RuntimeFeature.IsDynamicCodeSupported`. O teste espera `True`. Repare que o quarto teste roda a mesma sonda sem a diretiva e espera `False`: é o padrão Native AOT do projeto gerado.
4. **Shebang (TODO-03).** Em `ShebangApp`, a primeira linha precisa ser `#!/usr/bin/env dotnet`, seguida de um programa que imprime `shebang ok`. O compilador aceita isso como primeira linha (o teste é ignorado no Windows).
5. **Erro de compilação (TODO-04).** Em `AppWithCompileError`, devolva um programa que não compila (por exemplo, usando um nome inexistente). A execução deve sair com código diferente de zero e imprimir um erro `CSxxxx`.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar por que a mesma linha imprime `False` sem a diretiva e `True` com ela, e o que o SDK fez para o programa rodar sem projeto.

**Desafios opcionais**

- **TODO-05:** o último teste roda `dotnet project convert app.cs` no seu `AppWithProperty`. Abra o `app.csproj` gerado e ache `PackAsTool`, `UserSecretsId` e `PublishAot`: quais você escreveu e quais o SDK adicionou?
- **TODO-06:** numa pasta de rascunho, coloque uma classe `Greeter` em `greeter.cs` e use em `app.cs`. No SDK 10.0.100 o build falha com `CS0103`, porque o app é exatamente um arquivo. Verifique se o seu SDK suporta `#:include` antes de depender dele.

**Pré-requisitos:** top-level statements e raw string literals de C#, e o .NET 10 SDK (10.0.100 ou superior) no `PATH`.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Cada método começa lançando `NotImplementedException` com um comentário `TODO-NN` explicando o programa esperado, então os testes vermelhos são o seu checklist.

## Documentation Links

- [File-based apps, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/sdk/file-based-apps) (doc)
- [What's new in the SDK and tooling for .NET 10, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/whats-new/dotnet-10/sdk) (doc)
- [dotnet run command, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-run) (doc)
- [Native AOT deployment overview, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/) (doc)
- [Compilation config settings (dynamic code), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/runtime-config/compilation) (doc)
