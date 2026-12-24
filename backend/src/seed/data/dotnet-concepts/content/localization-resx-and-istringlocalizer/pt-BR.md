---
version: 1.3
updatedAt: 2026-12-24
title: "Localização: resx e IStringLocalizer"
summary: "O texto 10,5 foi lido como 105, sem nenhum erro, porque o servidor estava em inglês americano. Como o .NET decide o formato de números e datas, e como traduzir os textos de uma aplicação."
---
## Objective

No Brasil, a vírgula separa os centavos. Nos Estados Unidos, separa os milhares. Li os mesmos textos nas duas configurações:

| Texto | Em `pt-BR` | Em `en-US` |
|---|---|---|
| `10,5` | 10,5 | **105** |
| `1.234` | **1234** | 1,234 |

Nenhum erro apareceu. Um preço de dez e meio virou cento e cinco. É comum acontecer quando o código sai do seu computador, em português, e vai para um servidor em inglês.

## Use Cases

- Uma aplicação em mais de um idioma.
- Mostrar datas e números do jeito que cada pessoa conhece.
- Ler arquivos com números sem depender do servidor.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### São duas configurações

| Configuração | Decide | Exemplo |
|---|---|---|
| `CurrentCulture` | o **formato** de números e datas | `1.234,50` ou `1,234.50` |
| `CurrentUICulture` | o **idioma** dos textos | `Olá` ou `Hello` |

Uma pessoa pode querer textos em inglês com datas no formato brasileiro. Pedi `?culture=en-US&ui-culture=pt-BR` e recebi: `Olá, Ana! $1,234.50`.

### Para ler dados, use a neutra

```csharp
var price = decimal.Parse("10.5", CultureInfo.InvariantCulture);
```

A `InvariantCulture` não muda de um servidor para outro. Use-a em arquivos, no `ToString` do que vai ser lido por uma máquina, e entre sistemas. O JSON já funciona assim sozinho.

### A cultura não converte dinheiro

Formatei o mesmo número com `:C`:

```text
pt-BR   R$ 1.234,50
en-US   $1,234.50
de-DE   1.234,50 €
```

Parecem iguais, mas são três valores diferentes! O formato só troca o símbolo. Se o preço é em euros, o símbolo é sempre o do euro. Guarde a moeda ao lado do valor, e mostre essa:

```csharp
var brazil = CultureInfo.GetCultureInfo("pt-BR");
var text = order.Total.ToString("N2", brazil) + " " + order.Currency;   // 1.234,50 EUR
```

### Traduzindo os textos

Os textos ficam em arquivos `.resx`, um por idioma:

```text
Resources/SharedResource.resx       Hello = Hello, {0}!     (o padrão)
Resources/SharedResource.pt.resx    Hello = Olá, {0}!       (português)
```

```csharp
builder.Services.AddLocalization(o => o.ResourcesPath = "Resources");

var app = builder.Build();
app.UseRequestLocalization(o => o
    .SetDefaultCulture("en-US")
    .AddSupportedCultures("en-US", "pt-BR")
    .AddSupportedUICultures("en", "pt"));

app.MapGet("/hello", (IStringLocalizer<SharedResource> text) => text["Hello", "Ana"].Value);

app.Run();

public class SharedResource { }
```

O `{0}` recebe o primeiro argumento, `"Ana"`. A `SharedResource` é uma classe vazia: só serve para dar o nome aos arquivos.

Se falta um texto em português, ele usa o do padrão. Se não existe em nenhum, mostra a própria chave, como `Missing`, sem erro. Nos testes, confira o `text["Hello"].ResourceNotFound`.

### Quem escolhe o idioma?

Nesta ordem: `?culture=pt-BR` no endereço, depois um cookie, depois o cabeçalho `Accept-Language`, que o navegador manda sozinho.

Há uma armadilha. A minha primeira versão aceitava só `pt-BR` para os textos:

| O navegador pede | Só `pt-BR` | Com `pt`, como no exemplo |
|---|---|---|
| `pt-BR` | Português | Português |
| `pt` | **Inglês** | Português |
| `pt-PT` | **Inglês** | Português |

O .NET vai do específico para o geral (`pt-PT` para `pt`), nunca o contrário. Então, para textos, use o idioma (`pt`). Para formatos, use o país (`pt-BR`): só com `en`, o símbolo da moeda virou `¤`. E liste cada país que você atende: para `pt-PT`, o texto veio em português, mas os números continuaram no formato americano, porque `pt-PT` não está entre os formatos do exemplo.

### Se só aparece a chave

A minha página mostrou `Hello`, e não `Hello, Ana!`. O nome do projeto (assembly) era diferente do namespace principal, e o .NET não achou o arquivo, sem avisar. Com os dois iguais, funcionou. Se você precisa de nomes diferentes, `[assembly: RootNamespace("Shop")]` diz qual é.

### Em um container pequeno

Algumas imagens vêm sem os dados dos países. Aí, criar uma cultura dá erro:

```text
CultureNotFoundException: Only the invariant culture is supported
in globalization-invariant mode.
```

Use uma imagem que traga a biblioteca ICU (as *chiseled* têm uma versão com `-extra` no nome).

## Trade-offs

- **Comece cedo.** Tirar os textos de uma aplicação pronta é um trabalho longo e chato.
- **Não junte pedaços de frases.** A ordem das palavras muda em cada idioma. Traduza a frase inteira, com o `{0}` no meio.
- **Para buscadores, prefira o idioma no endereço** (`/pt/products`). O mesmo endereço com dois idiomas confunde o Google e os caches.

## Documentation Links

- [Globalization and localization in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/localization?view=aspnetcore-10.0) (doc)
- [Strategies for selecting language and culture in a localized ASP.NET Core app, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/localization/select-language-culture?view=aspnetcore-10.0) (doc)
- [Provide localized resources for languages and cultures in an ASP.NET Core app, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/localization/provide-resources?view=aspnetcore-10.0) (doc)
- [Localization in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/localization) (doc)
- [.NET globalization and ICU, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/globalization-icu) (doc)
- [Globalization config settings, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/runtime-config/globalization) (doc)
