---
version: 1.0
updatedAt: 2026-12-23
title: "Plugins com AssemblyLoadContext Descarregável"
summary: "Um host com dois plugins que usam versões diferentes da mesma biblioteca, e os três erros clássicos reproduzidos no .NET 11: o contrato carregado duas vezes, o Unload que não descarrega por causa de uma única referência, e tratar o contexto como barreira de segurança."
---
## Objective

Um plugin é código que a aplicação encontra e carrega enquanto roda, sem ter sido compilado com ela. No .NET, cada plugin vive em um `AssemblyLoadContext`: um espaço de nomes separado, no qual ele pode ter a própria versão de uma biblioteca. Se o contexto for **collectible**, também pode ser descarregado.

A ideia de carregar em contextos com nomes separados, e os problemas de identidade de tipos que vêm junto, foi descrita por Liang e Bracha em 1998 para os class loaders do Java. A lição é a mesma aqui: dois tipos com o mesmo nome, carregados por contextos diferentes, são **tipos diferentes**.

Este concept monta um host pequeno com dois plugins e mostra os três erros clássicos. As saídas vêm do .NET 11.

## Use Cases

- **Uma aplicação estendida por outros**: um editor, um ERP, uma ferramenta de build.
- **Duas partes que precisam de versões incompatíveis** da mesma biblioteca.
- **Atualizar uma extensão** sem reiniciar o processo.
- **Rodar código compilado na hora** e liberar a memória depois.

## Deep Dive

### O contrato

Um assembly pequeno, compartilhado pelo host e pelos plugins:

```csharp
namespace Contract;

public interface IPlugin
{
    string Run();
}
```

No projeto do plugin, duas configurações importam:

```xml
<PropertyGroup>
  <EnableDynamicLoading>true</EnableDynamicLoading>
</PropertyGroup>
<ItemGroup>
  <ProjectReference Include="../Contract/Contract.csproj">
    <Private>false</Private>
    <ExcludeAssets>runtime</ExcludeAssets>
  </ProjectReference>
</ItemGroup>
```

`EnableDynamicLoading` copia as dependências para a pasta de saída. `Private=false` deixa o contrato de fora, porque o host já o tem.

### O contexto

```csharp
sealed class PluginContext(string pluginPath)
    : AssemblyLoadContext(Path.GetFileNameWithoutExtension(pluginPath), isCollectible: true)
{
    private readonly AssemblyDependencyResolver _resolver = new(pluginPath);

    protected override Assembly? Load(AssemblyName name)
    {
        if (name.Name == "Contract") return null;   // usa o do host

        var path = _resolver.ResolveAssemblyToPath(name);
        return path is null ? null : LoadFromAssemblyPath(path);
    }
}
```

Devolver `null` significa "pergunte ao contexto padrão". O `AssemblyDependencyResolver` lê o `.deps.json` do plugin e encontra as bibliotecas dele.

```csharp
var context = new PluginContext(path);
var assembly = context.LoadFromAssemblyPath(path);
var type = assembly.GetTypes().First(t => typeof(IPlugin).IsAssignableFrom(t) && !t.IsAbstract);
var plugin = (IPlugin)Activator.CreateInstance(type)!;
```

Dois plugins, cada um com a sua versão da mesma biblioteca, no mesmo processo:

```
A usa Json 12.0.0.0 {"x":1}
B usa Json 13.0.0.0 {"x":1}
```

### Erro 1: o contrato carregado duas vezes

Se o contexto também carregar a própria cópia de `Contract.dll`:

```
InvalidCastException: Unable to cast object of type 'PluginA.P' to type 'Contract.IPlugin'.
```

A mensagem parece absurda, porque `P` implementa `IPlugin`. Mas implementa o `IPlugin` do contexto **dele**, e o host pede o do contexto padrão. A identidade de um tipo é o nome mais o contexto que o carregou. Tudo que cruza a fronteira precisa vir de um lugar só: o contrato, e também os tipos que aparecem nas assinaturas dele.

### Erro 2: o `Unload` que não descarrega

`Unload()` só inicia o processo. A memória vai embora quando ninguém mais se refere ao contexto:

```csharp
[MethodImpl(MethodImplOptions.NoInlining)]
static WeakReference RunOnce(string path)
{
    var context = new PluginContext(path);
    // carregar, usar...
    context.Unload();
    return new WeakReference(context);
}

var weak = RunOnce(path);
for (var i = 0; weak.IsAlive && i < 10; i++)
{
    GC.Collect();
    GC.WaitForPendingFinalizers();
}
```

| Situação | Descarregou? |
|---|---|
| nada guardado | sim, após 3 coletas |
| um objeto do plugin em um campo `static` | **não** |
| depois de soltar esse objeto | sim |

Uma única referência segura tudo: um evento assinado e não removido, um cache com chave `Type`, uma thread ainda rodando, um timer. Não há mensagem de erro. `NoInlining` evita que uma variável local do método que chama segure o contexto.

O `WeakReference` é o teste para ter na sua suíte: carregar, usar, descarregar, e conferir que ele morreu.

### Erro 3: tratar como segurança

O plugin roda no mesmo processo, com as mesmas permissões. Ele enxergou os assemblies do host por `AppDomain.CurrentDomain.GetAssemblies()`, e pode ler arquivos, variáveis de ambiente e memória. Um `AssemblyLoadContext` isola **versões**, e não **confiança**.

Para código de quem você não confia, use outro processo, um contêiner ou WebAssembly, e comunique-se por mensagens.

## Trade-offs

- **Plugin ou configuração.** Se todas as variações são suas e saem no mesmo deploy, uma interface e injeção de dependência resolvem sem nada disso.
- **O contrato é uma API pública.** Adicionar um método a `IPlugin` quebra os plugins já compilados. Use uma interface nova ou uma implementação padrão, e mantenha o contrato pequeno.
- **Não funciona com Native AOT**, que não tem em execução um compilador para carregar IL, e o trimming remove o que o plugin poderia usar.
- **Descarregar é opcional.** Se reiniciar o processo é aceitável, use um contexto que não seja collectible. Tira a parte mais difícil e algumas limitações.

## Documentation Links

- [Dynamic Class Loading in the Java Virtual Machine, Liang e Bracha, OOPSLA 1998](https://doi.org/10.1145/286936.286945) (paper)
- [Create a .NET application with plugins, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/tutorials/creating-app-with-plugin-support) (doc)
- [Understanding AssemblyLoadContext, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/dependency-loading/understanding-assemblyloadcontext) (doc)
- [How to use and debug assembly unloadability, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/assembly/unloadability) (doc)
