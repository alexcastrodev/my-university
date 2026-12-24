---
version: 1.1
updatedAt: 2026-12-24
title: "Arquivos Estáticos e MapStaticAssets"
summary: "O mesmo CSS, com 23 KB de um jeito e 741 bytes do outro. Como servir CSS, JavaScript e imagens no ASP.NET Core, e por que um arquivo que está na pasta dá 404."
---
## Objective

O ASP.NET Core tem dois jeitos de entregar os arquivos da pasta `wwwroot`. Pedi o mesmo CSS aos dois:

| | `UseStaticFiles` | `MapStaticAssets` |
|---|---|---|
| Tamanho que viaja | 23.292 bytes | **741 bytes** |
| O navegador pode guardar por um ano? | Você configura | Sim, com o nome especial |
| Um arquivo copiado depois | Entrega | **404** |

(O meu CSS é muito repetitivo. Em um de verdade, a diferença é menor, mas existe.)

O `MapStaticAssets` prepara tudo ao publicar. Esta lição mostra o que ele faz, e quando o antigo ainda é necessário.

## Use Cases

- Fazer um site carregar mais rápido, sem outra ferramenta.
- Evitar que o cliente veja o CSS antigo depois de uma atualização.
- Entregar arquivos enviados pelos usuários.

## Deep Dive

Publiquei e testei no .NET 10.0.16 e no 11.0.1, com os mesmos resultados.

### Ligando

```csharp
app.MapStaticAssets();
```

Ao publicar, cada arquivo ganha versões comprimidas:

```text
app.css        23292 bytes
app.css.gz      1505 bytes
app.css.br       741 bytes
```

O servidor escolhe a menor que o navegador aceita. Como já está pronta, ela não usa o processador em cada requisição.

### Dois nomes para o mesmo arquivo

| Endereço | O que o navegador faz |
|---|---|
| `/app.css` | Pergunta toda vez se mudou. Se não, recebe um `304`, sem conteúdo |
| `/app.1yorcq15ut.css` | Guarda por **um ano**, sem perguntar |

O pedaço estranho vem do conteúdo. Se o CSS muda, o nome muda, e ninguém vê a versão antiga.

Em Razor Pages, MVC e Blazor, o modelo pronto já usa esse nome. Em um HTML escrito à mão, você aponta para `app.css`, e fica com o primeiro comportamento.

### O arquivo que existe e dá 404

O `MapStaticAssets` só conhece o que existia ao publicar. Copiei um arquivo para a pasta depois:

```text
GET /late.txt     404
GET /             404   (o index.html existe)
GET /index.html   200
```

Ele também não procura o `index.html` quando alguém pede `/`. Para os dois casos, use os dois juntos:

```csharp
app.UseDefaultFiles();    // "/" vira "/index.html"
app.UseStaticFiles();     // olha o disco
app.MapStaticAssets();    // os preparados
```

Agora tudo respondeu 200, e o `app.css` continuou com 741 bytes.

### Arquivos dos usuários

Não os ponha em `wwwroot`. Use outra pasta, com um endereço próprio:

```csharp
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = new PhysicalFileProvider("/data/uploads"),
    RequestPath = "/uploads"
});
```

**Tudo ali é público.** Se só o dono pode ver um arquivo, entregue-o por uma rota que confere o login.

## Trade-offs

- **O `MapStaticAssets` é a escolha certa para o que está no seu projeto.** O antigo serve para o que chega depois.
- **Imagens não ganham com isso**: JPG e PNG já são comprimidos.
- **Milhares de arquivos consomem memória**, porque a lista fica carregada. Nesse caso, considere uma CDN.
- **Uma CDN na frente** atende mais rápido quem está longe. Os nomes com o pedaço do conteúdo funcionam bem com ela.

## Documentation Links

- [Serve static files in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/static-files) (doc)
- [What's new in ASP.NET Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
- [Response compression in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/response-compression) (doc)
- [ASP.NET Core Blazor static files, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/fundamentals/static-files) (doc)
- [Cache-Control header, MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control) (doc)
