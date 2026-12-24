---
version: 1.2
updatedAt: 2026-12-24
title: "Static SSR e Enhanced Navigation no Blazor"
summary: "Uma página que levava 2 segundos para aparecer passou a aparecer em 0,03, com a mesma consulta. Três truques do Blazor que fazem uma página estática parecer um aplicativo, sem conexão aberta e sem baixar o .NET."
---
## Objective

Em um bom restaurante, o garçom traz o pão e a água antes de o prato ficar pronto. Você não fica olhando para uma mesa vazia. Uma página pode fazer o mesmo. A minha consulta leva 2 segundos:

| Página | Algo aparece em | Pronta em |
|---|---|---|
| Comum | 2,02 s | 2,02 s |
| Com `[StreamRendering]` | **0,03 s** | 2,04 s |

É um de três truques que funcionam no modo **estático** do Blazor, em que o servidor só manda a página pronta:

1. mandar a página em pedaços;
2. trocar de página sem recarregar tudo;
3. enviar um formulário sem recarregar tudo.

## Use Cases

- Um site, uma loja ou um sistema de cadastros, sem o custo dos [modos interativos](blazor-render-modes-and-hosting-models).
- Uma página com uma parte lenta.
- Um formulário que devolve erro 400, ou que chega vazio.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com um navegador de verdade.

### 1. Em pedaços

```razor
@page "/report"
@attribute [StreamRendering]
@inject ReportService Reports

<h1>Sales</h1>
<p>@(total ?? "Loading...")</p>

@code {
    private string? total;

    protected override async Task OnInitializedAsync() => total = await Reports.TotalAsync();
}
```

A página sai com "Loading...", e o total chega depois, no mesmo pedido.

Há um cuidado: quando o primeiro pedaço sai, o status 200 já foi. Se a consulta falha depois, você não consegue mais responder 404 ou 500.

### 2. Trocando de página

Você não precisa fazer nada. Ao clicar em um link do site, o script do Blazor busca a página nova e troca só o que é diferente:

| | Link melhorado | Link comum |
|---|---|---|
| Pedidos | 1 | 5 |
| Variáveis do JavaScript | continuam | se perdem |

E aí está a armadilha: como a página não recarregou, um script que roda "quando a página carrega" roda só **uma vez**. O mapa da segunda página não aparece. A solução:

```javascript
Blazor.addEventListener("enhancedload", () => startMap());
```

Para desligar isso em um link, use `data-enhance-nav="false"`.

### 3. Formulários

```razor
@page "/contact"
@using System.ComponentModel.DataAnnotations

<EditForm Model="Input" FormName="contact" OnValidSubmit="Send" Enhance>
    <DataAnnotationsValidator />
    <InputText @bind-Value="Input!.Name" />
    <ValidationMessage For="() => Input!.Name" />
    <button type="submit">Send</button>
</EditForm>
<p>@message</p>

@code {
    [SupplyParameterFromForm] private ContactInput? Input { get; set; }
    private string? message;

    protected override void OnInitialized() => Input ??= new();
    private void Send() => message = $"Thank you, {Input!.Name}!";

    public class ContactInput
    {
        [Required, MinLength(2)] public string Name { get; set; } = "";
    }
}
```

- `FormName`: qual formulário da página foi enviado;
- `[SupplyParameterFromForm]`: preenche o objeto com o que veio. O `??=` é necessário, porque na primeira visita não veio nada;
- `Enhance`: envia sem recarregar. Digitei uma letra, vi a mensagem de erro, corrigi, e a página nunca recarregou.

A validação roda no **servidor**. É mais lenta que o JavaScript, mas ninguém consegue pulá-la.

Depois de salvar algo, mande a pessoa para outra página, com `NavigationManager.NavigateTo("/thanks")`. Sem isso, um F5 envia o formulário de novo. Deixe essa linha por último: desde o .NET 10, projetos novos continuam rodando o que vem depois dela.

### O erro 400

Outro site pode tentar enviar um formulário em nome do seu usuário. O Blazor recusa, com **400**. O que mudou é como ele descobre:

| Pedido | .NET 10 | .NET 11 |
|---|---|---|
| Sem o token escondido | 400 | 200 |
| Vindo de outro site | 400 | 400 |

No .NET 10, cada formulário leva um token escondido. O `EditForm` o põe sozinho. Em um `<form>` escrito à mão, você precisa pôr `<AntiforgeryToken />`, ou recebe 400.

No .NET 11, projetos novos olham o cabeçalho em que o navegador diz de onde o pedido veio. Se o seu projeto ainda tem `app.UseAntiforgery()`, ele continua com o token.

## Trade-offs

- **Não há memória entre dois pedidos.** Cada clique é uma página nova. Para um filtro ao vivo, use um pedaço interativo.
- **Os pedaços fazem a página pular** quando os dados chegam. Reserve o espaço com CSS.
- **Um proxy pode segurar os pedaços** e entregar tudo no fim. No nginx, olhe o `proxy_buffering`.

## Lab

Neste lab você constrói um Blazor Web App que usa só renderização estática no servidor (sem circuito e sem WebAssembly) e vê exatamente o que o servidor envia: páginas HTML comuns, um parâmetro de rota com restrição de tipo, uma query string ligada a um componente e um `EditForm` aprimorado que posta com token antiforgery, valida e segue o padrão Post/Redirect/Get. Você recebe o projeto `BlazorSsrLab` com cinco páginas, e o `Program.cs` registra só `AddRazorComponents()`, sem modo de renderização interativo. A ideia central é que o HTML puro já funciona sozinho e que o script `blazor.web.js` só acrescenta navegação e formulários aprimorados por cima.

**O cenário**

Hoje a home está vazia, o layout não carrega o script do Blazor, a rota de pedidos não tem restrição, a busca ignora a query string e o contato é um formulário comum que o Blazor não trata.

- `Home.razor`, `Orders.razor`, `Search.razor`, `Contact.razor`, `Thanks.razor`: as páginas, envolvidas por `MainLayout.razor` e `App.razor`.
- `ContactModel.cs`: o modelo do formulário, com `[Required(ErrorMessage = "Name is required")]` em `Name`.
- `Program.cs`: `AddRazorComponents`, `UseAntiforgery` e `MapRazorComponents<App>`.
- `SsrTests.cs`: chama o app em memória com `WebApplicationFactory` e confere HTML, status e cabeçalhos. Nenhum navegador é usado.

**O que você vai fazer, passo a passo**

1. **Home em HTML puro (TODO-00).** Em `Home.razor`, renderize `<h1>Home</h1>` e um parágrafo com a hora de renderização (`<span id="stamp">` com `DateTime.UtcNow.Ticks`). O teste confere `text/html` e que a página não referencia `blazor.server.js` nem `blazor.webassembly.js`.
2. **Carregar o script (TODO-01).** Em `App.razor`, carregue `_framework/blazor.web.js`. O `<base href="/" />` já está lá e o teste confere os dois.
3. **Restrição de rota (TODO-02).** Em `Orders.razor`, restrinja a rota a inteiro: `/orders/42` mostra `Order 42` e `/orders/abc` deve dar `404`.
4. **Query string (TODO-03).** Em `Search.razor`, ligue o valor `term` da query string ao parâmetro `Term`. `/search?term=blazor` mostra `Results for: blazor`, e um valor como `<b>` deve sair codificado (`&lt;b&gt;`).
5. **Formulário aprimorado (TODO-04).** Em `Contact.razor`, troque o formulário comum por um `EditForm` com `FormName` `contact` e `Enhance`. O HTML deve ter `method="post"`, `data-enhance`, o campo oculto `_handler` com valor `contact`, o token antiforgery e um input `Model.Name`. Mantenha `DataAnnotationsValidator` e um `ValidationMessage`, e chame `Submit` num post válido.
6. **Ligar o post e redirecionar (TODO-05).** Ligue o formulário postado em `Model` com `[SupplyParameterFromForm]`. Nome vazio re-renderiza a página com `200` e `Name is required`. Nome válido responde `302` para `/thanks?name=Ana` (Post/Redirect/Get), e essa página mostra `Thanks, Ana`.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar o que o servidor devolve em cada rota e por que o `EditForm` adiciona o token antiforgery sozinho. Os testes não executam o `blazor.web.js`, então para ver a navegação e os formulários aprimorados no navegador rode `dotnet run --project src/BlazorSsrLab`, abra a URL impressa e acompanhe a aba Network (um `fetch` por navegação em vez de recarregar o documento).

**Desafios opcionais**

- **TODO-06:** o teste `ShouldRejectPostWithoutAntiforgeryToken` (categoria `Bonus`) posta em `/contact` com o cookie mas sem o campo do token e espera `400`. Não há código a escrever: leia o `Program.cs`, ache a linha que faz o servidor rejeitar esse post e explique por que o `EditForm` do TODO-04 adiciona o token para você.

**Pré-requisitos:** noções de ASP.NET Core (roteamento, middleware, `WebApplicationFactory`), componentes Razor básicos (`@page`, `[Parameter]`, `@code`) e o .NET 10 SDK (os testes usam xUnit e `Microsoft.AspNetCore.Mvc.Testing`, restaurados do nuget.org).

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Para rodar só o trabalho obrigatório, use `dotnet test --filter "Category!=Bonus"`. Cada TODO está marcado em comentário no arquivo `.razor` correspondente, e os testes vermelhos mostram o que ainda falta.

## Documentation Links

- [ASP.NET Core Blazor navigation, enhanced navigation and form handling, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/fundamentals/navigation) (doc)
- [ASP.NET Core Razor component rendering, streaming rendering, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/rendering) (doc)
- [ASP.NET Core Blazor forms overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/forms/) (doc)
- [ASP.NET Core Blazor render modes, static SSR, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/render-modes) (doc)
- [ASP.NET Core Blazor JavaScript with static server-side rendering, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/javascript-interoperability/static-server-rendering) (doc)
