---
version: 1.1
updatedAt: 2026-12-24
title: "Cliente Blazor WebAssembly e Integração com API"
summary: "A API respondeu 200, e a tela mostrou: Failed to fetch. E a senha no appsettings.json estava aberta para qualquer um. O que muda quando o seu C# roda no navegador do cliente."
---
## Objective

Pus uma senha no `appsettings.json` de um projeto Blazor WebAssembly. Depois abri este endereço no navegador, sem login:

```text
https://my-site/appsettings.json

{"Secret":"my-password"}
```

Estava tudo ali. No WebAssembly, o seu programa vai **para a casa do cliente**. Tudo o que vai na caixa pode ser aberto: a configuração, e até o código C#.

Isso muda três coisas: onde ficam os segredos, como você chama a API, e o tamanho da caixa.

## Use Cases

- Fazer um cliente em Blazor WebAssembly que conversa com uma API.
- Entender o erro `TypeError: Failed to fetch`.
- Deixar a primeira carga mais leve.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com um navegador de verdade, um site em uma porta e a API em outra.

### Regra 1: nenhum segredo no cliente

Senha, chave, connection string: só no servidor. Se você precisa chamar um serviço pago com uma chave, a **sua** API faz a chamada.

E esconder um botão não é segurança. A verificação de "esta pessoa pode?" fica na API. Veja [autenticação e autorização](authentication-and-authorization-fundamentals).

### Chamar a API

```bash
dotnet add package Microsoft.Extensions.Http
```

```csharp
builder.Services.AddHttpClient("shop", client =>
    client.BaseAddress = new Uri("https://api.shop.com"));
```

```razor
@page "/products"
@inject IHttpClientFactory Factory

@if (error is not null)
{
    <p>@error</p>
}
else if (products is null)
{
    <p>Loading...</p>
}
else
{
    foreach (var product in products)
    {
        <p>@product.Name</p>
    }
}

@code {
    private record Product(int Id, string Name);
    private List<Product>? products;
    private string? error;

    protected override async Task OnInitializedAsync()
    {
        try
        {
            products = await Factory.CreateClient("shop")
                .GetFromJsonAsync<List<Product>>("api/products");
        }
        catch (HttpRequestException)
        {
            error = "We could not load the products. Try again.";
        }
    }
}
```

Trate os três estados: carregando, pronto e erro. A rede do cliente falha, e isso é normal.

### "Failed to fetch", mas a API respondeu 200

Este foi o resultado mais confuso:

| Chamada | O que a API viu | O que o cliente recebeu |
|---|---|---|
| `GET` | Rodou, e respondeu **200** | `TypeError: Failed to fetch` |
| `POST` com JSON | Só um `OPTIONS`, 405 | `TypeError: Failed to fetch` |

O navegador impede um site de ler a resposta de outro endereço, a não ser que aquele endereço permita. O nome disso é CORS. A API permite assim:

```csharp
builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
    policy.WithOrigins("https://shop.com").AllowAnyHeader().AllowAnyMethod()));

var app = builder.Build();
app.UseCors();
```

Depois disso, o `GET` deu 200 e o `POST` deu 201.

- A origem precisa ser **exatamente** a mesma. Abri o site por `localhost` em vez de `127.0.0.1`, e foi bloqueado de novo.
- O C# não sabe o motivo. Olhe o console do navegador (F12): ele diz "blocked by CORS policy".
- O CORS protege o **usuário do navegador**. Ele não protege a sua API: o primeiro `GET` da tabela rodou inteiro.

Mais detalhes em [CORS para SPA e WebAssembly](cors-for-spa-and-wasm-clients).

### O JSON que começa com `<`

Chamei `api/products` usando o `HttpClient` comum, que aponta para o próprio site:

```text
JsonException: ExpectedStartOfValueNotFound, < Path: $ | LineNumber: 0
```

Esse `<` é de `<!DOCTYPE html>`. O endereço não existe no site, então ele entregou o `index.html`, com código 200. Quando você vir esse erro, confira **o endereço** antes do JSON.

### O tamanho da caixa

| Projeto quase vazio, publicado | Download na primeira visita |
|---|---|
| .NET 10 | 2.350 KB |
| .NET 11 | 2.586 KB |

Na minha máquina isso levou 0,4 segundo. Em um celular com rede ruim, são vários. Nas próximas visitas, o navegador já guardou.

Para deixar mais leve:

- publique sempre em `Release`: o .NET tira o que não é usado, e comprime;
- se o site tem só um idioma, `<InvariantGlobalization>true</InvariantGlobalization>` tira mais um pouco;
- o [lazy loading](https://learn.microsoft.com/aspnet/core/blazor/webassembly-lazy-load-assemblies) baixa uma biblioteca grande só na página que a usa.

Teste a versão **publicada**. O que o .NET tira pode fazer falta para um código que usa reflexão, e isso não aparece com `dotnet run`.

### Preciso do WebAssembly?

| Sim | Não |
|---|---|
| Precisa funcionar sem internet | É um site de leitura |
| Muita interação, com milhares de pessoas | A primeira visita precisa ser rápida |
| A API já existe | Um sistema interno com poucos usuários |

## Trade-offs

- **O servidor fica leve, e a primeira visita fica pesada.**
- **A versão do cliente fica velha.** Alguém com a página aberta desde ontem chama a API com o código de ontem. Não quebre as chamadas antigas de uma vez.
- **É mais difícil investigar erros.** O erro acontece no computador da outra pessoa. Mande-o para o seu servidor.

## Documentation Links

- [Call a web API from an ASP.NET Core Blazor app, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/call-web-api) (doc)
- [Host and deploy ASP.NET Core Blazor WebAssembly, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/host-and-deploy/webassembly/) (doc)
- [Lazy load assemblies in ASP.NET Core Blazor WebAssembly, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/webassembly-lazy-load-assemblies) (doc)
- [Enable Cross-Origin Requests (CORS) in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/cors) (doc)
- [Configure the Trimmer for ASP.NET Core Blazor, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/host-and-deploy/configure-trimmer) (doc)
- [ASP.NET Core Blazor globalization and localization, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/globalization-localization) (doc)
