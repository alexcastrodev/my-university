---
version: 1.1
updatedAt: 2026-12-24
title: "Ciclo de Vida e Parâmetros de Componentes no Blazor"
summary: "Inverti uma lista, e a anotação escrita para a Ana ficou na linha da Carla. A vida de um componente Blazor, passo a passo, e os quatro erros que quase todo mundo comete nela."
---
## Objective

Uma lista de convidados tem um campo de anotação para cada um. Escrevi uma anotação para cada pessoa, e depois cliquei em "inverter a ordem":

| | Linha da C | Linha da B | Linha da A |
|---|---|---|---|
| Sem `@key` | anotação da **A** | anotação da B | anotação da **C** |
| Com `@key` | anotação da C | anotação da B | anotação da A |

Nenhum erro apareceu. O Blazor usou as mesmas linhas de novo e trocou só os nomes, como quem troca as plaquinhas das mesas, mas deixa as gavetas onde estavam.

Para evitar surpresas assim, você precisa saber quando um componente nasce, quando muda e quando morre.

## Use Cases

- Decidir onde pôr o código que carrega os dados.
- Entender por que a tela não atualizou.
- Corrigir uma lista que mistura os dados.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com um navegador de verdade, no modo `InteractiveServer`.

### A vida de um componente

| Momento | Método | Use para |
|---|---|---|
| Nasceu | `OnInitializedAsync` | carregar o que não depende de parâmetros |
| Recebeu valores | `OnParametersSetAsync` | carregar o que depende deles |
| Já está na tela | `OnAfterRenderAsync` | chamar JavaScript, iniciar um timer |
| Foi embora | `Dispose` | parar timers, sair de eventos |

Nos modos interativos, ele vive duas vezes: primeiro a "foto", e depois o vivo. Veja [os modos de renderização](blazor-render-modes-and-hosting-models). Na foto, o `OnAfterRender` não roda.

E a tela aparece **antes** de os dados chegarem. O meu log mostrou: nasceu, desenhou a tela, e só 300 ms depois os dados. Então trate sempre o "ainda carregando".

### Erro 1: uma lista sem chave

```razor
@foreach (var guest in guests)
{
    <li @key="guest.Id">@guest.Name <input placeholder="notes" /></li>
}
```

O `@key` diz quem é quem. Use o identificador do item, e nunca a posição. Ele é necessário quando as linhas guardam algo: um campo, uma marcação, uma animação.

### Erro 2: carregar no lugar errado

```razor
@inject ProductService Products

<p>@(product ?? "Loading...")</p>

@code {
    [Parameter] public int Id { get; set; }
    private int loadedId;
    private string? product;

    protected override async Task OnParametersSetAsync()
    {
        if (Id == loadedId) return;
        loadedId = Id;
        product = await Products.FindAsync(Id);
    }
}
```

Quando o `Id` muda de 1 para 2, o componente **não** nasce de novo. Só o `OnParametersSet` roda. Se a busca está no `OnInitialized`, a tela fica com o produto 1.

E por que o `if`? Porque `OnParametersSet` não quer dizer "mudou". O meu componente com uma lista como parâmetro recebeu essa chamada a cada clique em **outro** botão da página. Sem o `if`, seria uma consulta ao banco a cada clique.

### Erro 3: avisar o pai com uma `Action`

O filho precisa contar ao pai que alguém clicou. Use o `EventCallback`:

```razor
<button @onclick="() => OnBuy.InvokeAsync(Id)">Buy</button>

@code {
    [Parameter] public int Id { get; set; }
    [Parameter] public EventCallback<int> OnBuy { get; set; }
}
```

```razor
<BuyButton Id="42" OnBuy="id => cart.Add(id)" />
<p>In the cart: @cart.Count</p>

@code {
    private readonly List<int> cart = [];
}
```

Comparei os dois jeitos, com o pai contando os cliques:

| Clique por | Valor na tela do pai |
|---|---|
| `EventCallback` | 1 |
| `Action` | ainda 1 |
| `Action` | ainda 1 |
| `EventCallback` | **4** |

Com a `Action`, o número mudou na memória, mas ninguém avisou a tela do pai.

### Erro 4: atualizar de fora

Um timer roda em outra thread. Ao chamar o `StateHasChanged` dali, recebi:

```text
The current thread is not associated with the Dispatcher. Use InvokeAsync()...
```

O `InvokeAsync` põe o trabalho na fila certa:

```razor
@implements IDisposable

<p>@now.ToString("HH:mm:ss")</p>

@code {
    private DateTime now = DateTime.Now;
    private Timer? timer;

    protected override void OnAfterRender(bool firstRender)
    {
        if (firstRender)
            timer = new Timer(_ => InvokeAsync(Tick), null, 0, 1000);
    }

    private void Tick()
    {
        now = DateTime.Now;
        StateHasChanged();
    }

    public void Dispose() => timer?.Dispose();
}
```

E o `Dispose` para o timer. Sem ele, o timer continua rodando no servidor depois que a pessoa fechou a página.

### Preciso do `StateHasChanged`?

Quase nunca. Depois de um clique, o Blazor já atualiza a tela sozinho. Você só precisa dele quando a mudança vem **de fora**: um timer, ou uma mensagem de outro serviço.

## Trade-offs

- **`@key` em tudo não é necessário.** Para uma lista que só mostra textos, não faz diferença.
- **Muitos componentes pequenos se avisam muito.** Se um valor precisa descer cinco níveis, use um `CascadingValue`, ou um serviço.
- **O `OnAfterRender` roda depois de cada desenho.** Se ele muda algo e chama o `StateHasChanged` sem olhar o `firstRender`, nunca para.

## Lab

Neste lab você recebe uma biblioteca de componentes Razor com vários componentes pequenos, cada um com uma lacuna proposital. O seu trabalho é preencher essas lacunas até os testes passarem. A ideia central é tornar o ciclo de vida do componente Blazor visível e correto: a ordem dos hooks, os dois renders de um `OnInitializedAsync` assíncrono, parâmetros que avisam o pai com `EventCallback<T>`, recarregar só quando um parâmetro mudou de verdade, valores em cascata e código que acorda fora do dispatcher do renderer.

**O cenário**

Um conjunto de componentes didáticos, renderizados em memória pelos testes com bUnit (sem navegador, sem JavaScript, sem SignalR). O trabalho assíncrono é controlado por um `TaskCompletionSource` que o teste completa, nunca por um delay.

- `LifecycleProbe.razor`: registra no `CallLog` cada hook que roda.
- `AsyncLoader.razor`: mostra "Loading..." enquanto espera um `IDataSource`.
- `SelectableCard.razor` e `CardPicker.razor`: um cartão que avisa o pai, e o pai que exibe a escolha.
- `ProductView.razor`: carrega o nome de um produto por `ProductId` e também recebe um `List<int>` mutável (`Tags`).
- `ThemedLabel.razor`: um rótulo cuja classe depende de um tema.
- `Ticker.razor`: conta eventos de um `TickSource`, que pode disparar em qualquer thread.

**O que você vai fazer, passo a passo**

1. **Registrar os hooks (TODO-00).** Em `LifecycleProbe`, sobrescreva `SetParametersAsync` (chamando a base), `OnInitialized`, `OnInitializedAsync`, `OnParametersSet`, `OnParametersSetAsync`, `OnAfterRender` e `OnAfterRenderAsync`, adicionando uma entrada ao `Log` em cada um. Use o valor real de `firstRender`. Assim você vê que na segunda renderização os hooks de inicialização não rodam de novo.
2. **Carregar de forma assíncrona (TODO-01).** Em `AsyncLoader`, sobrescreva `OnInitializedAsync`, dê `await Source.LoadAsync()` e guarde o resultado em `data`. O componente renderiza "Loading..." no primeiro `await` e de novo quando a task termina.
3. **Devolver eventos ao pai (TODO-02).** Em `SelectableCard`, marque `Name` com `[EditorRequired]` e faça o botão invocar o `EventCallback<string>` com o nome (`@onclick`). Observe por que `CardPicker` atualiza sozinho: o `EventCallback` re-renderiza o dono do callback.
4. **Recarregar só quando o id mudou (TODO-03).** Em `ProductView`, o `List<int>` faz o `OnParametersSet` rodar a cada render do pai. Compare `ProductId` com `loadedId` e só chame o serviço quando ele realmente mudou.
5. **Ler o tema em cascata (TODO-04).** Em `ThemedLabel`, receba o tema com um `[CascadingParameter]` e use-o na classe (`label-dark`, `label-light`...). Sem valor em cascata, a classe continua `label-light`.
6. **Acordar fora do renderer (TODO-05).** Em `Ticker`, mova a mudança de estado e o `StateHasChanged` para dentro de `InvokeAsync`, e cancele a inscrição no `Dispose`. Sem isso o teste que dispara o evento numa thread de fundo quebra, e o componente vaza a inscrição.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar a ordem dos hooks na primeira e na segunda renderização, por que `ProductView` não pode confiar em `OnParametersSet` para detectar mudança, e por que um evento vindo de outra thread precisa passar por `InvokeAsync`.

**Desafios opcionais**

- **TODO-06:** em `Badge`, capture os atributos não declarados com `CaptureUnmatchedValues = true` num `Dictionary<string, object>?` e aplique-os no `span` com `@attributes`.
- **TODO-07:** em `CounterBox`, sobrescreva `ShouldRender` para pular o render quando só `Other` mudou, e confirme que `OnParametersSet` ainda roda.

**Pré-requisitos:** async/await e `TaskCompletionSource` em C#, componentes Razor (`[Parameter]`, `@code`) e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. A biblioteca já compila; os testes dos TODOs obrigatórios falham até você preencher cada componente, e cada TODO está marcado em comentário no próprio arquivo `.razor`.

## Documentation Links

- [ASP.NET Core Razor component lifecycle, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/lifecycle) (doc)
- [ASP.NET Core Razor component rendering, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/rendering) (doc)
- [ASP.NET Core Blazor event handling and EventCallback, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/event-handling) (doc)
- [ASP.NET Core Blazor cascading values and parameters, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/cascading-values-and-parameters) (doc)
- [Prerender ASP.NET Core Razor components, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/prerender) (doc)
