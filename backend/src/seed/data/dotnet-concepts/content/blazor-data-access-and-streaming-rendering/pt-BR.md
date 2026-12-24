---
version: 1.1
updatedAt: 2026-12-24
title: "Acesso a Dados e Streaming Rendering no Blazor"
summary: "O preço mudou no banco de 1 para 2, o usuário clicou em atualizar, e a tela continuou mostrando 1. Por que o DbContext se comporta diferente no Blazor, e a fábrica que resolve."
---
## Objective

Pus um botão "atualizar" que lê o preço no banco. Depois, outra pessoa mudou o preço de 1 para 2:

| Como o componente chega ao banco | Depois de clicar em atualizar |
|---|---|
| `@inject ShopDb` | **1** (o antigo) |
| `IDbContextFactory` | 2 |

O motivo: em uma API, o `DbContext` vive por um pedido, alguns milissegundos. Em um componente Blazor `InteractiveServer`, ele vive **enquanto a página ficar aberta**. E guarda o que já leu, como quem anota o preço em um papel e nunca mais olha a prateleira.

## Use Cases

- Ler e gravar no banco a partir de uma página interativa.
- Resolver o erro `A second operation was started on this context`.
- Usar o mesmo componente no servidor e no WebAssembly.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com um navegador de verdade e SQLite.

### A fábrica

```csharp
builder.Services.AddDbContextFactory<ShopDb>(o => o.UseSqlite("Data Source=shop.db"));
```

```razor
@page "/prices"
@rendermode InteractiveServer
@using Microsoft.EntityFrameworkCore
@inject IDbContextFactory<ShopDb> Factory

<button @onclick="LoadAsync" disabled="@busy">Refresh</button>
<p>@(price?.ToString() ?? "Loading...")</p>

@code {
    private decimal? price;
    private bool busy;

    protected override Task OnInitializedAsync() => LoadAsync();

    private async Task LoadAsync()
    {
        if (busy) return;
        busy = true;
        try
        {
            await using var db = await Factory.CreateDbContextAsync();
            price = await db.Products.Where(p => p.Id == 1).Select(p => p.Price).SingleAsync();
        }
        finally
        {
            busy = false;
        }
    }
}
```

O `IDbContextFactory` entrega um `DbContext` novo a cada vez que você pede. Você usa, e joga fora no fim, com o `await using`. Criar um é barato.

A variável `busy` evita o clique duplo, que iniciaria duas buscas.

### O segundo problema

Um `DbContext` faz só uma coisa por vez. E em uma página, várias coisas acontecem juntas: dois componentes carregando, um timer, um clique. Fiz 8 consultas ao mesmo tempo:

| | Resultado |
|---|---|
| Todas no mesmo `DbContext` | `A second operation was started on this context instance before a previous operation completed` |
| Cada uma com o seu, da fábrica | As 8 funcionaram |

### Em uma página estática, você pode injetar direto

Sem um modo de renderização, a página vive por um pedido, como em uma API. Ali, `@inject ShopDb` está certo.

Para ter os dois, registre a fábrica e também esta linha:

```csharp
builder.Services.AddScoped(sp =>
    sp.GetRequiredService<IDbContextFactory<ShopDb>>().CreateDbContext());
```

### A consulta que roda duas vezes

Uma página interativa é desenhada primeiro como uma "foto", e depois de novo, viva. Cada uma faz a sua consulta. Para usar o resultado da primeira na segunda, veja o `[PersistentState]` em [os modos de renderização](blazor-render-modes-and-hosting-models).

Cuidado no WebAssembly: esses dados vão dentro da página, e qualquer um consegue lê-los.

Se a consulta é lenta, e a página é estática, use o `[StreamRendering]`: [a página aparece antes dos dados](blazor-static-ssr-and-enhanced-navigation).

### No WebAssembly não há banco

O componente roda no computador do cliente. Se ele alcançasse o seu banco, a senha teria de estar ali, para todo mundo ver. Ele pede os dados por uma API.

Para usar o mesmo componente nos dois lugares, esconda de onde vêm os dados:

```csharp
public interface IProductReader
{
    Task<List<ProductItem>> ListAsync(CancellationToken ct);
}

public record ProductItem(int Id, string Name, decimal Price);

public class DbProductReader(IDbContextFactory<ShopDb> factory) : IProductReader
{
    public async Task<List<ProductItem>> ListAsync(CancellationToken ct)
    {
        await using var db = await factory.CreateDbContextAsync(ct);
        return await db.Products.OrderBy(p => p.Name).Take(50)
            .Select(p => new ProductItem(p.Id, p.Name, p.Price)).ToListAsync(ct);
    }
}

public class HttpProductReader(HttpClient http) : IProductReader
{
    public async Task<List<ProductItem>> ListAsync(CancellationToken ct) =>
        await http.GetFromJsonAsync<List<ProductItem>>("api/products", ct) ?? [];
}
```

No servidor, registre o `DbProductReader`. No projeto `.Client`, registre o `HttpProductReader`. O componente pede um `IProductReader`, e não sabe qual recebeu.

A rota `/api/products` precisa da sua própria verificação de quem está pedindo. Qualquer um pode chamá-la, sem passar pela sua tela.

## Trade-offs

- **Para uma tela de edição com vários passos**, você pode manter um `DbContext` no componente, criado pela fábrica, e fechá-lo no `Dispose`. É uma escolha, e não um acidente.
- **O `AsNoTracking` resolveria o preço antigo, mas não o segundo erro.** A fábrica resolve os dois.
- **Não carregue tudo.** Os dados de cada página aberta ficam na memória do servidor. Use o `Take`, e veja [tabelas grandes](blazor-quickgrid-and-virtualize).

## Lab

Neste lab você recebe um Blazor Web App pequeno que lista produtos de um SQLite em memória, mas sem o acesso a dados ligado. O seu trabalho é registrar a factory do `DbContext`, implementar o serviço de leitura e fazer a página `/products` entregar primeiro um placeholder e depois os dados. A ideia central é sentir na prática o jeito seguro de ler um banco no Blazor: um `DbContext` de vida curta por operação via `IDbContextFactory<T>`, consultas somente leitura sem change tracking e `[StreamRendering]` para o navegador não ficar esperando a query.

**O cenário**

Duas páginas mostram a mesma lista de produtos: `/products` deve fazer streaming, e `/products-plain` é o contraste, que espera os dados antes de mandar qualquer coisa. Para controlar a lentidão sem delay, as páginas aguardam um `ILoadGate` antes de consultar. Em produção ele completa na hora (`ImmediateGate`); os testes o trocam por um gate que ficam segurando fechado.

- `Program.cs`: sobe o SQLite em memória (shared-cache, com uma conexão "keeper" no DI para o banco não sumir) e semeia três produtos.
- `ProductService.cs`: `IProductService` e `DbProductService`, que recebe um `IDbContextFactory<ShopContext>`.
- `Components/Pages/Products.razor`: a página que deve fazer streaming.
- `Components/Pages/ProductsPlain.razor`: a mesma página sem `[StreamRendering]`, pronta, só para comparar.
- `Models.cs`: `Product`, `ShopContext` e o `ILoadGate`.

Os testes sobem o app inteiro em memória com `WebApplicationFactory<Program>`.

**O que você vai fazer, passo a passo**

1. **Registrar o acesso a dados (TODO-00).** Em `Program.cs`, use `AddDbContextFactory` com `UseSqlite(connectionString)` e registre `IProductService` como `DbProductService` (scoped).
2. **Ler com um contexto por chamada (TODO-01).** Em `ListAsync`, crie um contexto a partir da factory só para essa chamada (e descarte-o), use `AsNoTracking` e devolva os produtos ordenados por nome.
3. **Rodar queries sobrepostas (TODO-02).** Em `CountConcurrentlyAsync`, dispare o número pedido de queries com `Task.Run` e `Task.WhenAll`, cada uma criando o próprio contexto. Um `DbContext` não é thread safe, e é exatamente por isso que cada query precisa do seu.
4. **Carregar na página (TODO-03).** Em `Products.razor`, no `OnInitializedAsync`, faça `await Gate.WaitAsync()` e depois `items = await Service.ListAsync()`.
5. **Ligar o streaming (TODO-04).** Coloque `@attribute [StreamRendering]` em `Products.razor`. O primeiro flush deve conter `Loading...` e os dados chegam depois, na mesma resposta, como uma atualização de streaming (marcação `blazor-ssr`).
6. **Expor o JSON (TODO-05).** Em `Program.cs`, exponha `IProductService.ListAsync` como `GET /api/products`, o formato que um cliente WebAssembly chamaria, já que ele não alcança o banco.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar a diferença entre `/products` e `/products-plain` no que chega ao navegador e quando, e por que cada query paralela precisa de um contexto próprio. O teste de streaming tem um watchdog de 15 segundos: se o TODO-04 faltar, ele falha ali em vez de travar, e uma solução correta nunca espera por ele.

**Desafios opcionais**

- **TODO-06:** implemente `RenameAsync`: carregar o produto, mudar o nome e salvar dentro de um único contexto de vida curta, devolvendo `false` para um id desconhecido.
- **TODO-07 (sem teste):** num teste de rascunho ou console, injete um único `ShopContext` e rode oito `CountAsync` sobrepostos com `Task.Run`. Você costuma ver `InvalidOperationException` de segunda operação no mesmo contexto (com SQLite não é garantido). Depois troque pela factory. O que o `AsNoTracking` muda aqui, e o que ele não muda?

**Pré-requisitos:** C# com async/await, EF Core básico (`DbContext`, `DbSet`, LINQ), componentes Razor e o ciclo de vida (`OnInitializedAsync`), lifetimes de DI e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. O projeto compila no estado inicial, e os testes falham até você completar os TODOs marcados em comentário em `Program.cs`, `ProductService.cs` e `Products.razor`.

## Documentation Links

- [ASP.NET Core Blazor with Entity Framework Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/blazor-ef-core) (doc)
- [ASP.NET Core Blazor prerendered state persistence, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/state-management/prerendered-state-persistence) (doc)
- [ASP.NET Core Razor component rendering, streaming rendering, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/rendering) (doc)
- [Using a DbContext factory, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/dbcontext-configuration/#use-a-dbcontext-factory) (doc)
- [DbContext lifetime, configuration, and initialization, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/dbcontext-configuration/) (doc)
