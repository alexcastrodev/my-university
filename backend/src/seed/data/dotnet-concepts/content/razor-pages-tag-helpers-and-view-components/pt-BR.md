---
version: 1.1
updatedAt: 2026-12-24
title: "Razor Pages, Tag Helpers e View Components"
summary: "O link aparecia na página, não fazia nada, e não havia erro. Como fazer sites com HTML do servidor usando Razor Pages, e os erros silenciosos de quem está começando."
---
## Objective

Escrevi este link em uma página:

```html
<a asp-page="/Items/Index">Items</a>
```

E o navegador recebeu exatamente isso, com `asp-page` e sem `href`. Ao clicar, nada acontece. Não houve erro, nem ao compilar nem ao rodar.

Faltava uma linha em outro arquivo. `asp-page` é um **tag helper**: um atributo que o servidor troca por HTML de verdade. Sem a importação, é só texto.

O **Razor Pages** faz sites em que cada página é um arquivo HTML com a sua classe. Esta lição mostra como usá-lo.

## Use Cases

- Um sistema interno, com muitos formulários.
- Um site que funciona sem JavaScript.
- Dar manutenção em um site que já o usa.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### Uma página tem dois arquivos

O HTML, em `Pages/Items/Index.cshtml`:

```html
@page "{id:int?}"
@model IndexModel

<form method="post">
    <input asp-for="Input.Name" />
    <span asp-validation-for="Input.Name"></span>
    <button>Save</button>
    <button asp-page-handler="Delete" asp-route-id="1">Delete</button>
</form>
```

E a classe, em `Index.cshtml.cs`:

```csharp
public class ItemInput
{
    [Required, StringLength(20, MinimumLength = 3)] public string? Name { get; set; }
}

public class IndexModel(Store store) : PageModel
{
    [BindProperty] public ItemInput Input { get; set; } = new();
    public IReadOnlyList<Item> Items { get; private set; } = [];

    public void OnGet() => Items = store.All();                  // GET /Items

    public IActionResult OnPost()                                // POST /Items
    {
        if (!ModelState.IsValid) { Items = store.All(); return Page(); }
        store.Add(Input.Name!);
        return RedirectToPage();
    }

    public IActionResult OnPostDelete(int id)                    // POST /Items/1?handler=Delete
    {
        store.Remove(id);
        return RedirectToPage(new { id = (int?)null });
    }
}
```

O endereço vem da pasta: `Pages/Items/Index` é `/Items`.

### O que o tag helper escreve

```html
<input asp-for="Input.Name" />

<input type="text" id="Input_Name" name="Input.Name" value="" maxlength="20"
       data-val="true" data-val-required="The Name field is required." ... />
```

O nome, o tipo e as regras vieram da classe. Se você renomear a propriedade, a página não compila, em vez de falhar em silêncio.

A importação fica em `Pages/_ViewImports.cshtml`, e vale para aquela pasta e as de baixo:

```html
@addTagHelper *, Microsoft.AspNetCore.Mvc.TagHelpers
```

Se uma área nova não tem o `_ViewImports`, os links dela param de funcionar, como o meu.

### Formulários já vêm protegidos

| POST | Resposta |
|---|---|
| Sem o token da página | **400** |
| Com o token, nome com 1 letra | 200, a página com a mensagem |
| Com o token, válido | 302, vai para a próxima página |

O `<form method="post">` recebe um token escondido, que impede [outro site](csrf-protection-antiforgery-tokens-and-fetch-metadata) de mandar o formulário pelo usuário. Se você recebeu um 400 sem explicação, quase sempre é isso.

O 302 no fim é de propósito: sem ele, o F5 mandaria o formulário de novo.

### Três surpresas

1. **O `[BindProperty]` não lê a URL.** Em um GET, `?Input.Name=hi` foi ignorado. Use `[BindProperty(SupportsGet = true)]`.
2. **O nome errado de um handler não dá erro.** `?handler=Nope` rodou o `OnPost`.
3. **O `RedirectToPage()` mantém o número do endereço.** Depois de apagar o item 1, fui para `/Items/1`. É por isso que o exemplo tem `id = null`.

### Pedaços que se repetem

| Você precisa | Use |
|---|---|
| Só HTML, com dados que a página já tem | Partial: `<partial name="_Card" />` |
| HTML que busca os próprios dados | **View component** |
| Mudar uma tag | Um tag helper seu |

```csharp
public class CartViewComponent(ICart cart) : ViewComponent
{
    public string Invoke(string label = "items") => $"{cart.Count} {label}";
}
```

```html
@addTagHelper *, MyProject
<vc:cart label="products"></vc:cart>
```

### Devo começar um site novo com isso?

Para interfaces novas, a Microsoft recomenda o **Blazor**, que tem componentes. O Razor Pages continua com suporte, e é mais simples quando o site é quase só formulários e listas.

## Trade-offs

- **Cada clique carrega a página inteira.** Para algo muito interativo, use Blazor ou um front-end em JavaScript.
- **A validação no navegador depende do jQuery**, que vem no modelo do projeto. Sem ela, só a do servidor funciona, e é essa que protege.
- **Erros silenciosos**: abra a página e olhe o HTML gerado, ou escreva um teste que procura o `href`.

## Documentation Links

- [Introduction to Razor Pages in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/razor-pages/?view=aspnetcore-10.0) (doc)
- [Tag Helpers in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/tag-helpers/intro?view=aspnetcore-10.0) (doc)
- [Author Tag Helpers in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/tag-helpers/authoring?view=aspnetcore-10.0) (doc)
- [View components in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/view-components?view=aspnetcore-10.0) (doc)
- [Partial views in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/partial?view=aspnetcore-10.0) (doc)
- [Layout in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/layout?view=aspnetcore-10.0) (doc)
- [Prevent Cross-Site Request Forgery (XSRF/CSRF) attacks in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/anti-request-forgery?view=aspnetcore-10.0) (doc)
- [Razor file compilation in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/view-compilation?view=aspnetcore-10.0) (doc)
- [ASP.NET Core Razor SDK, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/razor-pages/sdk?view=aspnetcore-10.0) (doc)
- [Choose an ASP.NET Core web UI, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/tutorials/choose-web-ui?view=aspnetcore-10.0) (doc)
- [Model validation in ASP.NET Core MVC and Razor Pages, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/models/validation?view=aspnetcore-10.0) (doc)
