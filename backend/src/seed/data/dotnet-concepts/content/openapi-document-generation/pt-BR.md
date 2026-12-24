---
version: 1.2
updatedAt: 2026-12-24
title: "Geração de Documentos OpenAPI no ASP.NET Core 10"
summary: "Duas rotas iguais. Na documentação, uma explica tudo e a outra quase nada. Como o .NET escreve o contrato da sua API sozinho, e o que você precisa fazer para ele ficar bom."
---
## Objective

Estas duas rotas fazem a mesma coisa:

```csharp
app.MapGet("/vague/{id}", (int id) =>
    id == 1 ? Results.Ok(new Game(1, "Zelda", 1m)) : Results.NotFound());

app.MapGet("/clear/{id}", Api.Get);

public static class Api
{
    /// <summary>Gets a game by id.</summary>
    /// <param name="id">The game id.</param>
    public static Results<Ok<Game>, NotFound> Get(int id) =>
        id == 1 ? TypedResults.Ok(new Game(1, "Zelda", 1m)) : TypedResults.NotFound();
}
```

Mas o .NET as descreve assim:

| | `/vague` | `/clear` |
|---|---|---|
| Resumo | Nenhum | "Gets a game by id." |
| Resposta 200 | "OK", sem dizer o que vem | Um `Game` |
| Resposta 404 | **Não aparece** | Aparece |

Essa descrição é o **documento OpenAPI**: um JSON que diz tudo o que a sua API aceita e responde. Outros programas o leem para fazer uma página de documentação, ou para [gerar um cliente](scalar-http-files-and-client-generation).

Esta lição mostra como gerá-lo, e como deixá-lo bom.

## Use Cases

- Deixar o front-end conhecer a API sem ler o seu código.
- Gerar os tipos do cliente automaticamente.
- Perceber na revisão que alguém mudou o contrato.

## Deep Dive

Rodei tudo com o pacote `Microsoft.AspNetCore.OpenApi` 10.0.16 e 11.0.1.

### Ligando

```csharp
builder.Services.AddOpenApi();

var app = builder.Build();
if (app.Environment.IsDevelopment())
    app.MapOpenApi();        // /openapi/v1.json
```

O `if` é seu: sem ele, o documento fica aberto também em produção. Se a API não é pública, mantenha.

### Como dizer as respostas

`Results.Ok(...)` pode ser qualquer coisa, e o .NET não adivinha. Há dois jeitos:

- **`TypedResults`**, como em `/clear`. O compilador confere.
- **`.Produces<Game>()`** e `.ProducesProblem(404)` na rota. Ninguém confere.

### Comentários viram documentação

Ligue no projeto:

```xml
<GenerateDocumentationFile>true</GenerateDocumentationFile>
```

Agora o `/// <summary>` aparece no documento. Mas só em **métodos com nome**: em uma lambda, dentro do `MapGet`, o comentário se perde. Ali, use `.WithSummary("...")`.

### A regra que sumiu

Pus o mesmo limite em duas propriedades de um record:

```csharp
public record CreateGame(
    [Required, StringLength(50)] string Name,
    [property: StringLength(50)] string Name2);
```

```json
"name":  { "type": "string" },
"name2": { "maxLength": 50, "minLength": 0, "type": "string" }
```

Em um record, o atributo vai para o **parâmetro** do construtor, e o documento lê a **propriedade**. Escreva `property:`.

### A versão do formato

| | .NET 10 | .NET 11 |
|---|---|---|
| Padrão | 3.1 | **3.2** |

Algumas ferramentas ainda não leem a 3.2. Se a sua reclamar depois de atualizar, fixe a versão:

```csharp
builder.Services.AddOpenApi(o => o.OpenApiVersion = OpenApiSpecVersion.OpenApi3_1);
```

### Ajustando à mão

Para o que o código não diz, como o título:

```csharp
builder.Services.AddOpenApi(o => o.AddDocumentTransformer((document, context, ct) =>
{
    document.Info.Title = "Game Store API";
    return Task.CompletedTask;
}));
```

Existem também transformers para uma operação e para um tipo.

### Guarde o documento no Git

Com o pacote `Microsoft.Extensions.ApiDescription.Server`, o `dotnet build` escreve o JSON em um arquivo. Se ele está no repositório, uma mudança no contrato aparece na revisão, ao lado do código.

Cuidado: para gerá-lo, o build **inicia a sua aplicação**. Se ela conecta no banco ao iniciar, o build vai tentar também.

## Trade-offs

- **O documento diz o que o código declara, e não o que ele faz.** Se você esquece um 404, ninguém avisa.
- **Preços aparecem como "número ou texto"**: o .NET aceita `"10"` no lugar de `10`, e o documento diz isso. Alguns geradores de cliente não gostam.
- **Transformers quebram ao trocar de versão**: a biblioteca de baixo mudou no .NET 10 e no 11. Escreva poucos.

## Lab

Neste lab você recebe uma API de jogos com os endpoints já escritos, mas nenhum documento OpenAPI servido. O seu trabalho é registrar o gerador do pacote `Microsoft.AspNetCore.OpenApi`, servir `/openapi/v1.json` e depois moldar o que há nele com metadados de endpoint, transformers, exclusão e mais de um documento nomeado. A ideia central é sentir que o documento OpenAPI é derivado do código, e que você controla seu conteúdo por metadados e transformers em vez de escrever o JSON à mão.

**O cenário**

Os testes sobem a API em ambiente `Development`, leem o JSON servido com `System.Text.Json.Nodes` e conferem caminhos e propriedades, não o texto inteiro (a saída do gerador muda entre versões).

- `Program.cs`: tudo acontece aqui. Um grupo `/games` com `GET /{id}` (200 com `GameDto` ou 404), `GET /` e `GET /legacy`, mais `GET /internal/health` e `GET /admin/stats` fora do grupo.
- `GameDto.cs`: o record `GameDto(Id, Name, Price)` usado nas respostas.

**O que você vai fazer, passo a passo**

1. **Servir o documento (TODO-00).** Chame `AddOpenApi` (documento "v1") e `MapOpenApi`, para `/openapi/v1.json` responder. O lambda de opções é onde entram os TODO-02 e TODO-06.
2. **Descrever um endpoint (TODO-01).** Em `GET /games/{id}`, use metadados de endpoint para dar o resumo "Gets a game by id", o nome de operação (operationId) "GetGame", a tag "Games" e respostas tipadas: 200 com `GameDto` e 404.
3. **Personalizar o documento (TODO-02).** Adicione um document transformer com título "Game Store API", versão "2.0.0" e um servidor com url "https://api.example.com".
4. **Marcar um só endpoint como obsoleto (TODO-03).** Em `GET /games/legacy`, use um operation transformer anexado ao próprio endpoint, para que só ele fique `deprecated`.
5. **Esconder sem remover (TODO-04).** Tire `/internal/health` do documento, mantendo o endpoint funcionando.
6. **Criar um segundo documento (TODO-05).** Registre um documento chamado "admin" e faça `/admin/stats` aparecer só nele. Lembre que endpoints sem nome de grupo aparecem em todos os documentos.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir abrir `/openapi/v1.json` e `/openapi/admin.json` e explicar de onde vem cada pedaço do JSON, e por que `/games` aparece nos dois documentos enquanto `/admin/stats` aparece só em um.

**Desafios opcionais**

- **TODO-06:** adicione um schema transformer que define a descrição de todo `decimal` como `Money in euros`. Isso habilita o último teste (o de sufixo `_Bonus`).
- **TODO-07:** defina `options.OpenApiVersion` como `OpenApiSpecVersion.OpenApi3_0` e compare como `price` e as propriedades anuláveis são escritos em 3.0 e em 3.1.

**Pré-requisitos:** Minimal APIs e route groups, metadados de endpoint (lab de parameter binding) e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Todo o trabalho fica em `src/OpenApiLab/Program.cs`, onde cada TODO está marcado em comentário ao lado do endpoint que ele afeta; no começo os testes falham porque nenhum documento é servido.

## Documentation Links

- [Generate OpenAPI documents, ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/openapi/aspnetcore-openapi) (doc)
- [Customize OpenAPI documents, transformers, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/openapi/customize-openapi) (doc)
- [What's new in ASP.NET Core 10, OpenAPI, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0#openapi) (doc)
- [Use the generated OpenAPI documents, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/openapi/using-openapi-documents) (doc)
- [OpenAPI Specification v3.1.1](https://spec.openapis.org/oas/v3.1.1.html) (doc)
