---
version: 1.1
updatedAt: 2026-12-24
title: "Compressão de Resposta: Brotli, Gzip e Zstandard"
summary: "Duas linhas reduziram um JSON de 361 KB para 35 KB. E uma configuração errada fez a mesma resposta levar 376 ms. Como comprimir as respostas de uma API, e quando deixar isso para outro."
---
## Objective

Uma lista de 2.000 produtos, pedida à mesma API com configurações diferentes:

| Configuração | Tamanho | Tempo |
|---|---|---|
| Sem compressão | 361 KB | 0,7 ms |
| Com compressão, nível padrão | **35 KB** | 0,8 ms |
| Com compressão, nível **máximo** | 25 KB | **376 ms** |

Dez vezes menor, por quase nada. Mas o "máximo" era uma armadilha: cada requisição levou 470 vezes mais.

Esta lição mostra como ligar, qual nível usar, e quando comprimir é perigoso.

## Use Cases

- Uma API com listas grandes, usada em celulares.
- Uma aplicação em um contêiner, sem nginx nem CDN na frente.
- Descobrir por que as respostas chegam sem compressão.

## Deep Dive

Medi no Linux, com .NET 10.0.16 e 11.0.1, cliente e servidor na mesma máquina. Em uma rede de verdade, o tamanho menor economiza muito mais tempo.

### Ligando

```csharp
builder.Services.AddResponseCompression(o => o.EnableForHttps = true);   // veja "Segurança"

var app = builder.Build();
app.UseResponseCompression();      // antes das rotas
```

O navegador diz quais formatos entende, no cabeçalho `Accept-Encoding`, e o servidor escolhe um:

| O navegador aceita | O .NET 10 manda | O .NET 11 manda |
|---|---|---|
| `gzip, br` | Brotli (`br`) | Brotli |
| `gzip, br, zstd` | Brotli | **Zstandard** (`zstd`) |
| Nada | Sem compressão | Sem compressão |

### Qual nível?

| Nível | gzip | Brotli |
|---|---|---|
| `Fastest` (padrão) | 59 KB, 0,7 ms | 36 KB, 0,8 ms |
| `Optimal` | 38 KB, 1,7 ms | 34 KB, 1,3 ms |
| `SmallestSize` | 38 KB, 3,0 ms | 25 KB, **376 ms** |

Fique com o padrão. O máximo serve para arquivos que você comprime uma vez só, ao publicar, como faz o [MapStaticAssets](static-files-and-mapstaticassets).

O Zstandard do .NET 11, no padrão dele, deu 35 KB em 0,6 ms: o melhor da tabela.

### O que não é comprimido

- **Imagens e vídeos**: já são comprimidos. O meu PNG saiu intacto.
- **Tipos fora da lista**: acrescente o seu em `MimeTypes`.
- **Respostas pequenas não deveriam ser, mas são**: 11 bytes viraram **15**. Não há um tamanho mínimo.

### Segurança

Em HTTPS, a compressão vem **desligada**. O motivo é um ataque chamado BREACH: se a mesma página tem um segredo **e** um texto que o atacante escolhe, o tamanho comprimido dá pistas sobre o segredo.

- Uma lista de produtos: pode ligar.
- Uma página com formulário, que repete o que veio na URL: não comprima.

Se um proxy cuida do HTTPS, a aplicação vê só HTTP, e comprime mesmo sem o `EnableForHttps`. O risco é o mesmo.

### Preciso fazer isso?

Se há um nginx ou uma CDN na frente, deixe para ele: ele pode guardar a resposta pronta, e ignorar as pequenas. Veja quem está comprimindo:

```bash
curl -s -D - -o /dev/null -H "Accept-Encoding: br" https://your-site/list
```

Procure `content-encoding: br`.

## Trade-offs

- **Usa o processador em cada requisição.** Entre dois serviços na mesma rede, pode não valer a pena.
- **Faça em um lugar só**, na aplicação ou no proxy.
- **Se você usa um cache na frente**, confira se ele respeita o `Vary: Accept-Encoding`, que o .NET manda. Se não, alguém pode receber um formato que não entende.

## Lab

Neste lab você recebe uma API com quatro endpoints (370 KB de JSON, o mesmo corpo como `application/x-ndjson`, um corpo JSON de 11 bytes e um `image/png` de 50 KB) e nenhuma compressão. Você registra o middleware, estende os tipos MIME, lê a decisão sobre HTTPS da configuração e torna a ordem dos provedores configurável. Os testes pedem cada codificação e conferem `Content-Encoding`, `Vary` e o tamanho do que trafega. O lab usa `net11.0` e precisa do SDK 11. Sem Docker e sem certificado: os testes simulam HTTPS usando o endereço base `https://localhost`.

**O cenário**

- `Program.cs`: os quatro endpoints e um catálogo gerado de 2.000 produtos.
- Duas chaves de configuração: `Compression:EnableForHttps` e `Compression:PreferBrotli`, definidas pelos testes.

**O que você vai fazer, passo a passo**

1. **Registre a compressão (TODO-00).** Flag de HTTPS vinda da configuração, tipos MIME como os padrões mais `application/x-ndjson`, e Brotli depois Gzip somente quando `PreferBrotli` for true.
2. **Adicione o middleware (TODO-01).** Coloque-o antes dos endpoints.

**Como você sabe que terminou**

`dotnet test` fica verde. Para cada teste você consegue dizer quem decidiu: o `Accept-Encoding` do cliente, a ordem dos provedores, a lista de tipos MIME ou a flag de HTTPS. Também consegue dizer por que o corpo de 11 bytes cresceu.

**Desafios opcionais**

- **TODO-02:** escreva duas formas de deixar corpos pequenos sem comprimir e escolha uma.
- **TODO-03:** defina o nível do Gzip como `SmallestSize`, compare o tamanho com o padrão e diga o que você pagou.

**Pré-requisitos:** Minimal APIs, ordem de middlewares, o que é `Accept-Encoding` e o SDK 11.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. O starter compila e os testes de compressão falham até você completar os TODOs.

## Documentation Links

- [Response compression in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/performance/response-compression) (doc)
- [Breaking change: response compression always emits Vary: Accept-Encoding, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/breaking-changes/11/response-compression-always-vary) (doc)
- [RFC 8878: Zstandard Compression and the application/zstd Media Type](https://datatracker.ietf.org/doc/html/rfc8878) (doc)
- [BREACH (security exploit), Wikipedia](https://en.wikipedia.org/wiki/BREACH) (doc)
- [Vary header, MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Vary) (doc)
