---
version: 1.1
updatedAt: 2026-12-24
title: "QuickGrid e Virtualize no Blazor"
summary: "Uma página com 10.000 produtos criou 10.000 linhas e mandou 3,3 MB. Outra, com os mesmos produtos, criou 18 e mandou 0,2 MB. Dois componentes prontos do Blazor para tabelas grandes e listas longas."
---
## Objective

Uma janela mostra só um pedaço da rua. Você não precisa da rua inteira na sala para vê-la passar. Uma lista longa na tela pode fazer o mesmo. Com 10.000 produtos no banco:

| Página | Linhas criadas | Mandado ao navegador |
|---|---|---|
| Comum, com `@foreach` | 10.000 | 3.314 KB |
| Com `Virtualize` | **18** | 226 KB |
| Tabela com páginas de 10 | 10 | 240 KB |

Na segunda, o usuário rola normalmente, como se tudo estivesse ali. Fui para o meio da lista, e ela mostrou o produto 4.997, buscando só 18 linhas.

## Use Cases

- Uma tabela de produtos, pedidos ou clientes, com ordem e páginas.
- Uma lista longa que o usuário rola, como um histórico.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com um navegador de verdade e SQLite. Os números da tabela são do .NET 10. No .NET 11, o `Virtualize` deixa mais linhas prontas fora da tela: foram 42, e 278 KB.

### QuickGrid: uma tabela com páginas

```bash
dotnet add package Microsoft.AspNetCore.Components.QuickGrid.EntityFrameworkAdapter
```

```csharp
builder.Services.AddQuickGridEntityFrameworkAdapter();
```

```razor
@page "/products"
@rendermode InteractiveServer
@using Microsoft.AspNetCore.Components.QuickGrid
@inject ShopDb Db

<QuickGrid Items="Db.Products" Pagination="pages">
    <PropertyColumn Property="p => p.Name" Sortable="true" IsDefaultSortColumn="true" />
    <PropertyColumn Property="p => p.Price" Sortable="true" Format="0.00" />
</QuickGrid>
<Paginator State="pages" />

@code {
    private readonly PaginationState pages = new() { ItemsPerPage = 10 };
}
```

Parece que ele carrega tudo, mas veja a consulta que fez:

```sql
SELECT "p"."Id", "p"."Name", "p"."Price" FROM "Products" AS "p"
ORDER BY "p"."Name" LIMIT 10 OFFSET 0
```

A página e a ordem foram para o banco. Ele também faz um `COUNT`, para saber quantas páginas há.

Esse `ORDER BY` só existe por causa do `IsDefaultSortColumn`. Quando o tirei, a consulta foi sem ordem nenhuma. Aí, o banco pode entregar as linhas na ordem que quiser, e o mesmo produto pode aparecer em duas páginas. Escolha sempre uma coluna inicial.

O `ShopDb` injetado aqui vive tanto quanto a página. Para uma tela que só lê, com uma tabela, funciona. Se há outras, use [a fábrica](blazor-data-access-and-streaming-rendering).

### O que mudou no .NET 11

Em uma página **sem** modo de renderização, cliquei em "próxima página":

| Versão | Resultado |
|---|---|
| .NET 10 | Nada aconteceu |
| .NET 11 | Foi para `?page=2`, e mostrou o produto 11 |

No 11, os botões viraram links, e a página e a ordem ficam no endereço. O usuário pode salvar, mandar para alguém, e voltar com o navegador. Se você tem CSS ou testes que procuram botões no cabeçalho, revise-os.

### Virtualize: uma lista longa

```razor
@page "/all-products"
@rendermode InteractiveServer
@using Microsoft.AspNetCore.Components.Web.Virtualization
@using Microsoft.EntityFrameworkCore
@inject IDbContextFactory<ShopDb> Factory

<div style="height: 500px; overflow-y: auto">
    <Virtualize Context="product" ItemsProvider="LoadAsync" ItemSize="50">
        <div style="height: 50px">@product.Name</div>
    </Virtualize>
</div>

@code {
    private async ValueTask<ItemsProviderResult<Product>> LoadAsync(ItemsProviderRequest request)
    {
        await using var db = await Factory.CreateDbContextAsync(request.CancellationToken);
        var total = await db.Products.CountAsync(request.CancellationToken);
        var items = await db.Products.AsNoTracking().OrderBy(p => p.Id)
            .Skip(request.StartIndex).Take(request.Count)
            .ToListAsync(request.CancellationToken);
        return new ItemsProviderResult<Product>(items, total);
    }
}
```

Três cuidados:

- a caixa precisa de uma **altura fixa**, com barra de rolagem. Sem ela, não há janela;
- `ItemSize` é a altura de cada linha, em pixels. Se está errado, a barra de rolagem pula;
- a consulta precisa de um `OrderBy`.

No .NET 11, o compilador avisa (`BL0011`) e pede um `ItemComparer`, que diz quando dois itens são o mesmo.

### Páginas ou rolagem?

| Páginas (`QuickGrid`) | Rolagem (`Virtualize`) |
|---|---|
| Procurar algo, comparar, imprimir | Acompanhar um histórico, uma conversa |
| O usuário sabe onde está: "página 3" | É mais rápido para passar os olhos |

Na dúvida, prefira páginas. Com o `Virtualize`, o Ctrl+F do navegador acha só as 18 linhas que existem.

## Trade-offs

- **Páginas muito distantes são lentas.** `OFFSET 900000` faz o banco ler e jogar fora 900.000 linhas. Ofereça um bom filtro, para ninguém precisar ir até lá.
- **O `COUNT` também custa**, em uma tabela com milhões de linhas.
- **O QuickGrid é simples de propósito.** Para editar na célula, agrupar ou exportar, procure um componente comercial ou outra biblioteca.

## Lab

Neste lab você monta uma página de Blazor Web App com `QuickGrid` (paginação e ordenação guardadas na URL, sobre um `IQueryable` e sobre um `ItemsProvider`) e um feed com `Virtualize`. Os testes usam `WebApplicationFactory` para o HTML das páginas estáticas (linhas e links) e bUnit 2.15.2 para os componentes. O lab usa `net11.0` e precisa do SDK 11.

**O que você vai fazer, passo a passo**

1. **Grade paginada e ordenável (TODO-00).** Em `Products.razor`, adicione 5 itens por página, um `Paginator`, colunas ordenáveis e ordenação padrão por nome.
2. **Página e ordenação pela URL (TODO-01).** `?page=2&sort=Name&direction=desc` mostra `Name18` a `Name14`.
3. **Links (TODO-02).** Cabeçalhos e paginador são âncoras com os hrefs esperados.
4. **ItemsProvider (TODO-03).** Em `Remote.razor`, peça ao serviço só a fatia solicitada.
5. **Virtualize (TODO-04).** Em `Feed.razor`, renderize uma janela de 10.000 itens.
6. **bUnit (TODO-05).** O teste da grade precisa de `WaitForAssertion`; leia por quê.

**Como saber que terminou:** `dotnet test` verde. **Pré-requisitos:** componentes Blazor e noções de SSR estático, xUnit, bUnit e o SDK do .NET 11. **Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`.

## Documentation Links

- [ASP.NET Core Blazor QuickGrid component, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/quickgrid) (doc)
- [ASP.NET Core Razor component virtualization, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/virtualization) (doc)
- [What's new in ASP.NET Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-11?view=aspnetcore-11.0) (doc)
- [Breaking change: QuickGrid controls render as links, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/breaking-changes/11/quickgrid-controls-render-as-links) (doc)
- [bUnit documentation](https://bunit.dev/docs/getting-started/) (doc)
