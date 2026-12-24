---
version: 1.2
updatedAt: 2026-12-24
title: "Assemblies, Frameworks e Como o Host os Resolve"
summary: "O arquivo estava na pasta, e o .NET disse que não encontrou o arquivo. O que acontece entre o dotnet App.dll e a primeira linha do seu programa, e como resolver o FileNotFoundException."
---
## Objective

Copiei a `LibB.dll` para a pasta da aplicação e rodei:

```text
FileNotFoundException: Could not load file or assembly 'LibB, Version=1.0.0.0'.
The system cannot find the file specified.
```

Mas o arquivo **estava lá**. Apaguei outro arquivo, o `App.deps.json`, e o programa funcionou.

O .NET não procura bibliotecas na pasta: ele segue uma **lista**. Esta lição mostra os arquivos que nascem com o seu programa, o que cada um faz, e como resolver esse tipo de erro.

## Use Cases

- Resolver `Could not load file or assembly`.
- Resolver `You must install .NET to run this application`.
- Carregar plugins, cada um com as suas versões.

## Deep Dive

Rodei tudo com .NET 10 no Linux.

### O que há na pasta

| Arquivo | O que é |
|---|---|
| `App.dll` | O seu código. Ele se chama **assembly** |
| `App` ou `App.exe` | Um programa pequeno que só inicia a `App.dll` |
| `App.deps.json` | A **lista** das bibliotecas que ele usa |
| `App.runtimeconfig.json` | De qual .NET ele precisa |

### Como ele começa

1. Lê o `runtimeconfig.json`: "preciso do .NET 10.0.0".
2. Procura um instalado. No meu caso, escolheu o 10.0.16, porque correções da mesma versão são aceitas.
3. Lê o `deps.json`, e monta a lista do que pode ser carregado.
4. Só então roda o seu código.

Para ver cada passo, na tela:

```bash
DOTNET_HOST_TRACE=1 dotnet App.dll
```

### Se a biblioteca não é encontrada

| Situação | O que fazer |
|---|---|
| A `.dll` não está na pasta | A publicação ficou incompleta. Publique de novo |
| A `.dll` está lá, mas não no `deps.json` | Não copie arquivos à mão. Adicione a referência ao projeto e publique |
| Há outra versão lá | Veja qual pacote pediu, com `dotnet nuget why` |

E se a mensagem é `You must install .NET`, falta o runtime, ou a variável `DOTNET_ROOT` aponta para a pasta errada.

### Duas versões da mesma biblioteca

Normalmente, o programa só pode ter uma. Ao carregar a segunda:

```text
FileLoadException: ... Assembly with same name is already loaded
```

Para plugins, existe o `AssemblyLoadContext`: um espaço separado para cada um.

```csharp
class PluginContext(string folder) : AssemblyLoadContext(isCollectible: true)
{
    protected override Assembly? Load(AssemblyName name)
    {
        var path = Path.Combine(folder, name.Name + ".dll");
        return File.Exists(path) ? LoadFromAssemblyPath(path) : null;
    }
}
```

Com dois espaços, as duas versões conviveram: `tax v1 and tax v2`. E consegui tirar um da memória com `Unload()`, sem reiniciar.

Cuidado: a classe `Tax` de um espaço **não** é o mesmo tipo que a classe `Tax` do outro. Para conversar com os plugins, use uma interface que vive no programa principal. Veja [plugins](plugins-with-collectible-assemblyloadcontext).

### Mudando uma classe de biblioteca

Quem já compilou com a `LibA` continua procurando lá. Deixe um aviso na antiga:

```csharp
[assembly: TypeForwardedTo(typeof(Shapes.Greeter))]
```

Troquei as duas bibliotecas sem recompilar a aplicação, e ela encontrou a classe no lugar novo.

## Trade-offs

- **A lista evita surpresas, e impede o improviso**: um arquivo esquecido na pasta não entra por acaso.
- **Usar o .NET instalado** deixa a pasta pequena, e depende da máquina. A alternativa é [mandar tudo junto](self-contained-single-file-and-trimmed-publishing).
- **Plugins em espaços separados gastam mais memória**: cada um carrega a sua cópia.
- **O `Unload` só funciona se ninguém mais usa nada de lá**: basta uma referência esquecida para ele ficar, sem nenhum aviso.

## Documentation Links

- [Default probing, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/dependency-loading/default-probing) (doc)
- [Understanding System.Runtime.Loader.AssemblyLoadContext, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/dependency-loading/understanding-assemblyloadcontext) (doc)
- [Managed assembly loading algorithm, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/dependency-loading/loading-managed) (doc)
- [Type forwarding in the common language runtime, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/assembly/type-forwarding) (doc)
- [Reference assemblies, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/assembly/reference-assemblies) (doc)
- [Troubleshoot app launch failures, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/runtime-discovery/troubleshoot-app-launch) (doc)
- [Reference assemblies in Roslyn (refout), dotnet/roslyn](https://github.com/dotnet/roslyn/blob/main/docs/features/refout.md) (doc)
