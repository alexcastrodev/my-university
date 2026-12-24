---
version: 1.1
updatedAt: 2026-12-24
title: "Roteamento, Layouts e Navegação no Blazor"
summary: "Alguém digitou ?page=abc no endereço, e o site deu erro 500. Como o Blazor escolhe a página pelo endereço, como receber valores sem quebrar, e como dizer que algo não existe."
---
## Objective

O endereço de uma página é algo que o usuário pode mudar. Ele apaga uma letra, copia pela metade, inventa um número. A sua página precisa sobreviver a isso. Chamei duas páginas com valores ruins:

| Endereço | Resposta |
|---|---|
| `/orders/abc`, com `{Id:int}` na rota | 404, página não encontrada |
| `/products?page=abc`, recebido como `int` | **500, erro do servidor** |

A primeira está certa. A segunda enche o seu log de erros que não são seus.

## Use Cases

- Criar páginas com um endereço como `/orders/42`.
- Receber filtros e números de página pelo endereço.
- Dar à área de administração um menu próprio.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### Uma página e o seu valor

```razor
@page "/orders/{Id:int}"
@inject OrderService Orders
@inject NavigationManager Nav

<h1>Order @Id</h1>
<p>@order</p>

@code {
    [Parameter] public int Id { get; set; }
    private string? order;

    protected override async Task OnParametersSetAsync()
    {
        order = await Orders.FindAsync(Id);
        if (order is null)
            Nav.NotFound();
    }
}
```

O `@page` dá o endereço. O `{Id:int}` só aceita um número inteiro: `/orders/42` abriu, e `/orders/abc` deu 404 sem nem tocar no seu código.

| Rota | Aceita |
|---|---|
| `/orders/{Id:int}` | só um número |
| `/files/{*Path}` | tudo o que vem depois, com as barras |
| `/hello/{Name?}` | com ou sem um nome |

### Valores depois do `?`

```razor
@page "/products"

<p>Page @Page</p>

@code {
    [SupplyParameterFromQuery(Name = "page")] public string? PageText { get; set; }

    private int Page => int.TryParse(PageText, out var number) && number > 0 ? number : 1;
}
```

Receba como **texto**, e converta você mesmo. Se você declara a propriedade como `int`, o `?page=abc` dá o 500 da tabela.

### Quando não existe

O pedido 999 tem o formato certo, mas não existe. O `Nav.NotFound()` responde com **404** e mostra a página `NotFound.razor`.

Não escreva só "pedido não encontrado" em uma página normal: o status seria 200, e o Google guardaria uma página vazia.

### Carregue os dados no lugar certo

Olhe o exemplo: a busca está no `OnParametersSetAsync`, e não no `OnInitializedAsync`. Se a aplicação inteira é interativa, ao ir de `/orders/1` para `/orders/2` o Blazor pode usar o mesmo componente de novo. O `OnInitialized` não roda outra vez, e a tela continua com o pedido 1.

### O menu que acende

```razor
<NavLink href="" Match="NavLinkMatch.All">Home</NavLink>
<NavLink href="products">Products</NavLink>
```

O `NavLink` é um link que recebe a classe `active` quando você está naquela página. Sem o `Match`, ele acende para tudo o que **começa** com aquele endereço. Pus o link `Home` sem o `Match`, e ele ficou aceso em todas as páginas: todo endereço começa com o vazio.

### Layouts: a moldura

O **layout** é o que se repete em volta das páginas: cabeçalho, menu, rodapé. O `@Body` é o lugar da página. Um pode ficar dentro de outro:

```razor
@inherits LayoutComponentBase
@layout MainLayout

<nav><NavLink href="admin/users">Users</NavLink></nav>
@Body
```

Para usá-lo em uma pasta inteira, crie um `_Imports.razor` nela, com uma linha: `@layout AdminLayout`.

Mas um layout não é uma fechadura. Para proteger as páginas, ponha `@attribute [Authorize]` no mesmo `_Imports.razor`.

### Indo para outra página pelo código

```csharp
Nav.NavigateTo("/orders/42");
var next = Nav.GetUriWithQueryParameter("page", Page + 1);
```

A segunda linha muda só o `page` e mantém os outros filtros do endereço.

## Trade-offs

- **O endereço é uma promessa.** As pessoas o salvam e mandam para outras. Se você o mudar, redirecione o antigo.
- **Uma página pode ter várias linhas `@page`.** Prático em uma migração, mas escolha uma como a oficial, por causa do Google.
- **Deixe os filtros no endereço**, e não em uma variável. Assim, o F5 e o botão "voltar" funcionam.

## Documentation Links

- [ASP.NET Core Blazor routing and navigation, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/fundamentals/routing) (doc)
- [ASP.NET Core Blazor navigation, NavigationManager and NavLink, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/fundamentals/navigation) (doc)
- [ASP.NET Core Blazor layouts, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/layouts) (doc)
- [What's new in ASP.NET Core 10, Blazor NotFound handling, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
- [Handle errors in ASP.NET Core, status code pages re-execution, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/error-handling) (doc)
