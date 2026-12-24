---
version: 1.1
updatedAt: 2026-12-24
title: "Estado no SSR do Blazor: TempData, Session e CacheView"
summary: "O Bruno abriu a página e leu: Hello, Ana! Faltava uma palavra no cache. Onde guardar uma mensagem, um carrinho e um pedaço lento de uma página Blazor estática, e o cuidado que cada lugar pede."
---
## Objective

A minha página tem um pedaço lento, de 300 ms. Eu o pus em cache com o novo `CacheView` do .NET 11. Depois, três pessoas entraram:

| Quem entrou | Sem `VaryByUser` | Com `VaryByUser` |
|---|---|---|
| Ana | Hello, Ana! | Hello, Ana! |
| Bruno | **Hello, Ana!** | Hello, Bruno! |
| Ana de novo | Hello, Ana! (2 ms) | Hello, Ana! (3 ms) |

O cache é uma foto na parede: todo mundo que passa vê a mesma. Se a foto tem o nome de alguém, cada pessoa precisa da sua.

Uma página estática esquece tudo quando termina. Esta lição mostra onde guardar o que não pode ser esquecido.

## Use Cases

- Mostrar "foi salvo" depois de enviar um formulário.
- Guardar um carrinho ou os passos de um cadastro.
- Não calcular de novo um pedaço caro a cada visita.

## Deep Dive

Rodei tudo no .NET 11.0.1. Os três recursos abaixo **não existem no .NET 10**.

### Qual lugar usar?

| O que você precisa guardar | Onde |
|---|---|
| Um filtro, ou a página de uma lista | No endereço: `?page=2` |
| Uma mensagem que aparece uma vez | TempData |
| Um carrinho, até a pessoa ir embora | Sessão |
| Um pedaço lento, igual para muita gente | `CacheView` |
| Algo que não pode se perder | O banco |

Comece pelo endereço. É o mais simples, e a pessoa pode mandar o link para alguém. Veja [rotas](blazor-routing-layouts-and-navigation).

### TempData: um recado para a próxima página

Depois de salvar, é bom mandar a pessoa para outro endereço. Sem isso, um F5 envia o formulário de novo. Mas aí a mensagem se perde no caminho. O TempData é um bilhete que vai junto:

```razor
@page "/flash"
@inject NavigationManager Navigation

<p>@shown</p>

<EditForm Model="Form" FormName="flash" OnValidSubmit="Save">
    <InputText @bind-Value="Form!.Name" />
    <button type="submit">Save</button>
</EditForm>

@code {
    [SupplyParameterFromTempData] private string? Message { get; set; }
    [SupplyParameterFromForm] private NameForm? Form { get; set; }
    private string? shown;

    protected override void OnInitialized()
    {
        Form ??= new();
        shown = Message;
        Message = null;
    }

    private void Save()
    {
        Message = $"{Form!.Name} was saved.";
        Navigation.NavigateTo("flash");
    }

    private class NameForm { public string? Name { get; set; } }
}
```

O bilhete vai em um cookie criptografado. Testei enviar "Ana" e abrir a página três vezes:

| | Com `Message = null` | Sem essa linha |
|---|---|---|
| 1ª visita | Ana was saved. | Ana was saved. |
| 2ª visita | (nada) | Ana was saved. |
| 3ª visita | (nada) | **Ana was saved.** |

Ler **não** apaga. Quem joga o bilhete fora é você.

Um cookie é pequeno, e vai em todos os pedidos. Guarde nele uma frase curta, e nunca uma lista.

### Sessão: uma gaveta para cada visitante

```csharp
builder.Services.AddDistributedMemoryCache();
builder.Services.AddSession();

var app = builder.Build();
app.UseSession();
```

```razor
[SupplyParameterFromSession] private string? Items { get; set; }

private void Add() => Items = Items is null ? Form!.Item : $"{Items}, {Form!.Item}";
```

Adicionei `apple` e depois `pear`, e a página mostrou `apple, pear`. Outro navegador viu vazio.

O navegador guarda só um número, e os dados ficam no servidor. Então:

- com o `AddDistributedMemoryCache`, um reinício apaga todos os carrinhos;
- com dois servidores, cada um tem as suas gavetas, e o carrinho aparece e some. Aí, use o Redis;
- ela tem prazo de validade. Um carrinho importante vai no banco.

### CacheView: um pedaço da página já pronto

```razor
<CacheView VaryByUser="true" ExpiresAfter="TimeSpan.FromMinutes(5)">
    <p>Hello, @HttpContext?.User.Identity?.Name!</p>
    <MonthlySummary />
</CacheView>

@code {
    [CascadingParameter] private HttpContext? HttpContext { get; set; }
}
```

Pergunte sempre: **"este pedaço muda conforme o quê?"** E diga:

| Muda com | Use |
|---|---|
| Quem está logado | `VaryByUser="true"` |
| Algo no endereço | `VaryByQuery="category"` |
| O idioma | `VaryByCulture="true"` |

Com o `VaryByQuery`, `?category=a` e `?category=b` tiveram cada um a sua cópia, e a segunda visita ao `a` não calculou nada.

E dentro dele, não ponha formulários nem nada secreto.

### E no .NET 10?

- Mensagem: vá para `?saved=true`, e a página decide a frase.
- Sessão: use o `HttpContext.Session` diretamente.
- Cache: guarde **os dados** em cache, e não o HTML. Veja [cache](caching-imemorycache-hybridcache-and-distributed).

## Trade-offs

- **Cada um desses lugares deixa a página um pouco mais difícil de entender.** O que está no endereço, você vê. O que está na sessão, não.
- **O `CacheView` mostra dados antigos até o prazo acabar.** Escolha o prazo perguntando: "por quanto tempo isto pode estar errado?"
- **Uma página interativa não precisa disto para o seu estado.** Ela vive enquanto está aberta, e guarda as coisas em variáveis comuns.

## Lab

Neste lab você monta um Blazor Web App que usa só server-side rendering estático e guarda estado entre requisições de três formas: uma mensagem flash com TempData após Post/Redirect/Get, um carrinho na sessão e um bloco de notícias cacheado pelo `CacheView` por valor da query string. Os testes chamam o app em memória com `WebApplicationFactory`, mantêm um conjunto de cookies por `HttpClient` (um navegador cada) e leem o HTML e os headers `Set-Cookie`. Nenhum navegador é usado. O lab usa `net11.0` e precisa do SDK 11.

**O que você vai fazer, passo a passo**

1. **Mensagem flash (TODO-00).** Em `Flash.razor`, forneça `Message` a partir do TempData para que `GET /flash` mostre `saved hello` uma vez depois do POST.
2. **Um navegador, uma mensagem (TODO-01).** Um segundo cliente não pode vê-la.
3. **Carrinho na sessão (TODO-02).** Em `Cart.razor`, forneça `Items` a partir da sessão e registre a sessão em `Program.cs`.
4. **Bloco em cache (TODO-03).** Em `News.razor`, envolva o bloco em `CacheView` variando por `category`.
5. **Base path (TODO-04).** Em `App.razor`, emita `<base href="/" />` com `BasePath`.
6. **Bônus.** Leia `ShouldStoreTempDataInSessionWhenConfigured` e descubra a opção que move o TempData para a sessão.

**Como saber que terminou:** `dotnet test` verde. **Pré-requisitos:** noções de SSR estático e o SDK do .NET 11 (xUnit, `Microsoft.AspNetCore.Mvc.Testing` 11.0.0). **Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`; use `--filter "Category!=Bonus"` para a parte obrigatória.

## Documentation Links

- [What's new in ASP.NET Core 11, Blazor, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-11?view=aspnetcore-11.0) (doc)
- [ASP.NET Core Blazor state management, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/state-management/) (doc)
- [Session and state management in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/app-state) (doc)
- [ASP.NET Core Blazor forms overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/forms/) (doc)
