---
version: 1.1
updatedAt: 2026-12-24
title: "Render Modes e Modelos de Hospedagem do Blazor"
summary: "O botão apareceu na tela, mas clicar nele não fazia nada, e não havia erro. No Blazor, cada componente escolhe onde roda. O que cada modo de renderização faz, quanto custa, e por que o seu código pode rodar duas vezes."
---
## Objective

Com o Blazor, você faz páginas web em C#, no lugar do JavaScript. Mas onde esse C# roda? Você escolhe, para cada componente. Se não escolher, o servidor manda só a página pronta, como uma foto impressa. Um botão em uma foto não funciona: por isso o clique não faz nada.

Abri a mesma página com um botão em cada modo:

| Modo | Baixou | O botão funciona? | Quem executa o clique |
|---|---|---|---|
| Estático (o padrão) | 63 KB | **Não** | ninguém |
| `InteractiveServer` | 59 KB | Sim | o servidor |
| `InteractiveWebAssembly` | **2.216 KB** | Sim | o navegador |
| `InteractiveAuto` | 2.209 KB | Sim | o servidor agora, o navegador na próxima visita |

## Use Cases

- Entender por que um botão não responde.
- Escolher o modo de cada página do seu site.
- Descobrir por que uma consulta ao banco é feita duas vezes.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com um navegador de verdade. Os tamanhos são de uma aplicação quase vazia, no .NET 10.

### Escolhendo o modo

```razor
@page "/counter"
@rendermode InteractiveServer

<button @onclick="() => count++">Clicks: @count</button>

@code {
    private int count;
}
```

A linha `@rendermode` é o que dá vida ao botão.

- **Estático**: textos, artigos, a página de um produto. Rápido, e bom para o Google. Formulários funcionam.
- **Server**: cada clique viaja até o servidor por uma conexão aberta, e volta só a mudança. Bom para sistemas internos.
- **WebAssembly**: o navegador baixa o .NET e roda tudo ali. Bom para quem fica muito tempo na página, ou sem internet.
- **Auto**: usa o servidor na primeira visita, enquanto baixa o resto. Na segunda, rodou no navegador.

Comece pelo estático, e ligue a interatividade **só no componente** que precisa. Uma página estática pode ter um pedaço interativo dentro dela:

```razor
<LikeButton @rendermode="InteractiveServer" />
```

Escolha em um lugar só: se o `LikeButton.razor` já tem a linha `@rendermode`, isto não compila (`RZ10024`).

O contrário não funciona: dentro de um componente interativo, tudo é interativo.

### O seu código roda duas vezes

Nos modos interativos, o servidor manda primeiro uma foto, para a tela não ficar em branco. Depois o componente nasce de novo, agora vivo. Sorteei um número no `OnInitialized`:

```text
na foto            96269
agora vivo         43110
```

O número mudou na frente do usuário. Se fosse uma consulta ao banco, seriam duas.

A solução é passar o valor da foto para o componente vivo:

```razor
@page "/products"
@rendermode InteractiveServer
@inject ProductService Catalog

@foreach (var product in Items ?? [])
{
    <p>@product</p>
}

@code {
    [PersistentState] public List<string>? Items { get; set; }

    protected override async Task OnInitializedAsync() =>
        Items ??= await Catalog.ListAsync();
}
```

Com o `[PersistentState]`, o número foi o mesmo nos dois: `12166` e `12166`.

Não use esse atributo em um componente colocado numa página sem modo: recebi um **erro 500** (`The registered callback PersistProperty must be associated with a component or define an explicit render mode`).

Outra saída é desligar a foto, com `@rendermode @(new InteractiveServerRenderMode(prerender: false))`. Aí o código roda uma vez só, mas a página começa em branco.

### No WebAssembly, o navegador não é o servidor

O código vai para o computador do cliente. Então:

- nunca ponha senhas ou chaves nele: qualquer um consegue lê-las;
- ele não alcança o seu banco. Pede os dados por uma API;
- o componente fica no projeto `.Client`, que é o que o navegador baixa.

E por causa da foto, o mesmo componente também roda **uma vez no servidor**. Um serviço registrado só no `.Client` dá erro ali. Registre-o nos dois projetos.

### No Server, cada aba tem um custo

Cada aba aberta mantém uma conexão e os dados da tela na memória do servidor. Se a conexão cai por muito tempo, esses dados podem se perder. Salve o que importa no banco, e não em uma variável.

## Trade-offs

- **O Server é o mais simples de escrever**, mas não funciona sem internet, e cada clique espera a viagem até o servidor.
- **O WebAssembly tira o peso do seu servidor**, e o põe na primeira visita: 2 MB em uma aplicação vazia.
- **O Auto junta os dois, e também os dois problemas**: o componente precisa funcionar nos dois lugares. Use só se precisar.

## Documentation Links

- [ASP.NET Core Blazor render modes, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/render-modes) (doc)
- [ASP.NET Core Blazor hosting models, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/hosting-models) (doc)
- [Prerender ASP.NET Core Razor components, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/prerender) (doc)
- [Blazor prerendered state persistence, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/state-management/prerendered-state-persistence) (doc)
- [What's new in ASP.NET Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
