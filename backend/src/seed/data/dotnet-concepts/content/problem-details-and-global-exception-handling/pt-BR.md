---
version: 1.1
updatedAt: 2026-12-24
title: "ProblemDetails e Tratamento Global de Exceções"
summary: "O erro tinha a senha do banco, e o cliente não a viu. Como dar a todos os erros de uma API o mesmo formato, em três linhas, sem um try/catch em cada rota."
---
## Objective

Por padrão, os erros de uma API vêm **vazios**: só o número, e mais nada. Acrescentei uma linha de cada vez:

| Linhas | Rota que não existe | Rota que lança uma exceção |
|---|---|---|
| Nenhuma | 404, vazio | 500, vazio |
| `AddProblemDetails` | 404, vazio | 500, vazio |
| + `UseStatusCodePages` | 404 **com JSON** | 500, vazio |
| + `UseExceptionHandler` | 404 com JSON | 500 **com JSON** |

Você precisa das três. Com só a primeira, nada muda, e não há aviso.

Esta lição mostra como montar isso, e como transformar as suas próprias exceções na resposta certa.

## Use Cases

- Deixar o front-end tratar todos os erros do mesmo jeito.
- Transformar "jogo não encontrado" em 404, em um lugar só.
- Não vazar informações internas.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### As três linhas

```csharp
builder.Services.AddProblemDetails();

var app = builder.Build();
app.UseExceptionHandler();      // exceções
app.UseStatusCodePages();       // 404, 400 e outros sem corpo
```

```json
{
  "type": "https://tools.ietf.org/html/rfc9110#section-15.5.5",
  "title": "Not Found",
  "status": 404,
  "traceId": "00-9be57bb681b3b0f4..."
}
```

Esse formato é um padrão, a **RFC 9457**, e muitas bibliotecas já sabem lê-lo. O `traceId` ajuda você a achar a mesma requisição no log.

### A senha não vazou

A minha rota falhou assim:

```csharp
throw new InvalidOperationException("Server=db;Password=hunter2");
```

O cliente recebeu só `"status": 500` e um título genérico. A mensagem ficou no log.

Ela vazaria se **você** pusesse `exception.Message` na resposta. Só faça isso com exceções que você escreveu para o cliente ler.

### As suas exceções

```csharp
public class GameNotFoundException(int id) : Exception($"Game {id} not found");

public class DomainErrors(IProblemDetailsService problems) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(
        HttpContext context, Exception exception, CancellationToken ct)
    {
        if (exception is not GameNotFoundException) return false;   // não é minha, passe adiante

        context.Response.StatusCode = 404;
        return await problems.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = context,
            ProblemDetails = { Status = 404, Title = "Game not found", Detail = exception.Message }
        });
    }
}

builder.Services.AddExceptionHandler<DomainErrors>();
```

| A rota lança | Antes | Depois |
|---|---|---|
| `GameNotFoundException` | 500 | **404**, "Game 42 not found" |
| Qualquer outra | 500 | 500, genérico |

Você pode registrar várias. Elas são chamadas em ordem, até uma devolver `true`.

### Duas surpresas

**1. A exceção tratada some do log.** Desde o .NET 10, o que a sua classe resolveu não é registrado como erro. Para um "não encontrado", ótimo. Para um banco que não respondeu, escreva no log você mesmo.

**2. Um navegador recebe um corpo vazio.** Pedi com `Accept: text/html`, e o 500 veio sem nada. O JSON só vai para quem aceita JSON.

### A mesma informação em todos

```csharp
builder.Services.AddProblemDetails(o => o.CustomizeProblemDetails = c =>
{
    c.ProblemDetails.Instance = c.HttpContext.Request.Path;
    c.ProblemDetails.Extensions["service"] = "games-api";
});
```

## Trade-offs

- **Não use uma exceção para o que é normal.** Um jogo que não existe, em uma busca, é `Results.NotFound()`: mais rápido, e mais fácil de acompanhar.
- **O cliente não deve comparar o `title`**: ele mudou do .NET 10 para o 11, de "An error occurred..." para "Internal Server Error". Use o `status`, ou um `type` seu.
- **Teste os três casos**: um 404, um 400 e uma exceção. É fácil perder um deles.

## Lab

Neste lab você recebe uma API com quatro cenários de falha que hoje devolvem corpos vazios ou o que o host decidir. O seu trabalho é ligar o serviço de problem details, o middleware de exception handler, as status code pages e um `IExceptionHandler` que mapeia os seus próprios tipos de exceção. A ideia central é fazer um 404, uma rota inexistente, um timeout e uma exceção não tratada responderem com o mesmo formato `application/problem+json`, sem vazar mensagens de exceção para os clientes.

**O cenário**

- `Program.cs`: registra os serviços e o pipeline (com TODOs) e mapeia `/games/{id:int}` (só o id 1 existe, os outros lançam `GameNotFoundException`), `/timeout` (lança `TimeoutException` com um host interno na mensagem) e `/boom` (lança `InvalidOperationException` com `password=secret123` na mensagem).
- `GameNotFoundException.cs`: a exceção de domínio, com a mensagem `Game {id} not found`.
- `DomainExceptionHandler.cs`: um `IExceptionHandler` com um `switch` que decide status e título. Devolve `false` para o que não é dele e escreve com `IProblemDetailsService`. Só a mensagem das exceções próprias é segura para aparecer em `Detail`.

Os testes rodam em ambiente `Production` e conferem o content type, o `Instance`, o `Retry-After` e que nenhum segredo vaza.

**O que você vai fazer, passo a passo**

1. **Registrar os problem details (TODO-00).** Em `Program.cs`, chame `AddProblemDetails` e personalize para que todo documento tenha `Instance` igual ao caminho da requisição (quando ainda não estiver definido).
2. **Registrar e ativar o handler (TODO-01 e TODO-02).** Registre `DomainExceptionHandler` como exception handler e adicione o middleware de exception handler, para que exceções lançadas virem respostas.
3. **Dar corpo às respostas vazias (TODO-03).** Adicione as status code pages. Só registrar o serviço não escreve corpo numa rota desconhecida: descubra qual middleware pede isso.
4. **Mapear as exceções (TODO-04 e TODO-05).** No `switch` de `DomainExceptionHandler`, `GameNotFoundException` vira `(404, "Game not found")` e `TimeoutException` vira `(503, "Service temporarily unavailable")`.
5. **Avisar quando tentar de novo (TODO-06).** Para o timeout, que é temporário, envie o header `Retry-After` com 5 segundos.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar por que `/boom` responde um 500 genérico sem a mensagem da exceção, por que o handler devolve `false` para exceções desconhecidas e por que o `AddProblemDetails` sozinho não cobre a rota inexistente.

**Desafios opcionais**

- **TODO-07:** peça `/boom` com `curl` usando `Accept: text/html` e compare com `Accept: application/json`. O que o writer padrão faz?
- **TODO-08:** troque o `return false` das exceções desconhecidas por `return true` sem escrever nada. O que o cliente recebe?

**Pré-requisitos:** Minimal APIs básicos, ordem dos middlewares (lab do pipeline) e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. O app compila no estado inicial e os testes falham até você completar os TODOs marcados em comentário em `Program.cs` e `DomainExceptionHandler.cs`.

## Documentation Links

- [Handle errors in ASP.NET Core APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/error-handling-api) (doc)
- [Handle errors in ASP.NET Core, IExceptionHandler, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/error-handling) (doc)
- [IExceptionHandler interface, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.diagnostics.iexceptionhandler) (doc)
- [IProblemDetailsService interface, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.http.iproblemdetailsservice) (doc)
- [Problem Details for HTTP APIs, RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) (doc)
