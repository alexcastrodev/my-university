---
version: 1.1
updatedAt: 2026-12-24
title: "O Pipeline de Middleware e o Program.cs"
summary: "Desci uma linha, e o navegador parou de conseguir chamar a API. O caminho que cada requisição faz dentro do ASP.NET Core, e por que a ordem das linhas importa."
---
## Objective

Estas duas aplicações têm as mesmas linhas. Só a ordem muda:

| Ordem | Resposta ao navegador de outro site |
|---|---|
| CORS, e depois o login | 204, permitido |
| O login, e depois CORS | **401, bloqueado** |

Antes de chamar a API, o navegador pergunta se pode, e essa pergunta vai sem login. Na segunda ordem, o login recusa a pergunta.

Cada requisição passa por uma fila de etapas, chamadas de **middleware**, na ordem em que você as escreveu. Esta lição mostra como ler e montar essa fila.

## Use Cases

- Descobrir por que uma rota nunca é chamada.
- Medir o tempo de todas as requisições em um lugar só.
- Transformar qualquer erro em uma resposta organizada.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### Na ida e na volta

Um middleware faz algo, chama o próximo, e faz mais algo na volta:

```csharp
app.Use(async (context, next) =>
{
    // na ida
    await next(context);
    // na volta
});
```

Pus dois, A e B, e anotei o caminho:

| Requisição | Caminho | Resposta |
|---|---|---|
| `/hello` | A → B → **rota** → B → A | 200 |
| `/hello?deny=1` | A → A | 401 |
| `/nope` | A → B → B → A | 404 |

Na segunda, o B respondeu sem chamar o `next`. A rota nem ficou sabendo.

### A ordem recomendada

```csharp
app.UseExceptionHandler();     // primeiro, para pegar os erros de todos os outros
app.UseHsts();
app.UseHttpsRedirection();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.MapGames();                // as rotas no fim
```

O que protege os outros vem antes. O CORS vem antes do login, pelo motivo do começo.

### Dois erros que provoquei

**1. `Run` no meio.** Ele não tem um `next`: é o fim da fila.

```csharp
app.Run(c => c.Response.WriteAsync("terminal"));   // esqueci aqui
app.MapGet("/hello", () => "hello");
```

O `/hello` passou a responder `terminal`. Todas as rotas sumiram, sem nenhum erro.

**2. Mudar o cabeçalho tarde demais.** Depois que a resposta começou a ser enviada, não há volta:

```csharp
await next(context);
context.Response.Headers["X-Time"] = "1";   // InvalidOperationException, e o cabeçalho não chega
```

O jeito certo é pedir para ser avisado logo antes:

```csharp
context.Response.OnStarting(() =>
{
    context.Response.Headers["X-Time"] = "1";
    return Task.CompletedTask;
});
await next(context);
```

### Escrevendo uma classe

```csharp
public class RequestIdMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context, StoreDb db)   // criado em cada requisição
    {
        context.Response.Headers["X-Request-Id"] = context.TraceIdentifier;
        await next(context);
    }
}

app.UseMiddleware<RequestIdMiddleware>();
```

A classe é criada **uma vez só**. Então, não peça o banco no construtor: peça no `InvokeAsync`, como no exemplo.

### O que o .NET acrescenta sozinho

Você não precisa escrever `UseRouting`. E em `Development` ele já põe uma página com os detalhes do erro. Em `Production` não, e por isso você precisa do `UseExceptionHandler`.

O `dotnet run` usa `Development` por causa do arquivo `launchSettings.json`. A aplicação publicada não lê esse arquivo, e nasce em `Production`.

## Trade-offs

- **A ordem não é conferida ao compilar.** Faça um teste que chama a API sem login e a partir de outro site.
- **Middleware roda em todas as requisições**: algo lento ali deixa tudo lento. Para só algumas rotas, use um filtro: `group.AddEndpointFilter(...)`.
- **Prefira os prontos**: para erros, CORS, compressão e limites, o .NET já tem.

## Lab

Neste lab você recebe um app com um portão de manutenção, um middleware de correlation id e alguns endpoints, mas com o pipeline incompleto e parcialmente na ordem errada. O seu trabalho é completá-lo e corrigi-lo. A ideia central é ler o `Program.cs` como um pipeline: saber o que `Use`, `Run` e `Map` fazem, por que a ordem importa, como um curto-circuito aparece visto de fora e como escrever um middleware por convenção.

**O cenário**

Os testes mandam requisições pelo servidor em memória e conferem headers, status e corpos.

- `Program.cs`: o portão de manutenção (`app.Use`, que responde 503 quando `Maintenance:Enabled` está ligado, exceto em `/health`, e curto-circuita sem chamar `next`), o registro do `CorrelationIdMiddleware` e os endpoints `/health`, `/hello` e `/boom` (este lança `InvalidOperationException("kaboom")`).
- `CorrelationIdMiddleware.cs`: o middleware por convenção (`InvokeAsync`), ainda sem lógica, com a constante do header `X-Correlation-Id`.

**O que você vai fazer, passo a passo**

1. **Capturar exceções (TODO-00).** Adicione um middleware inline (`app.Use`) que envolve o resto do pipeline em try/catch e responde 500 com o corpo `caught: <mensagem>`. Decida onde ele deve ficar para enxergar as exceções de tudo que vem depois dele.
2. **Corrigir a ordem (TODO-01).** O 503 do portão não leva o header `X-Correlation-Id`. Os dois registros estão invertidos: ajuste para que o id também esteja nas respostas curto-circuitadas.
3. **Criar um ramo (TODO-02).** Mapeie `/branch` para um ramo separado (`Map`) cujo delegate terminal (`Run`) escreve `pathBase=<PathBase> path=<Path>`. Assim você vê `Path` e `PathBase` mudarem dentro do ramo.
4. **Implementar o middleware (TODO-03).** Em `InvokeAsync`, use o header `X-Correlation-Id` da requisição se existir, senão gere um novo (um `Guid` no formato "N"). Guarde em `ctx.Items["CorrelationId"]` e escreva no header da resposta, tudo ANTES de chamar `next`, porque depois que a resposta começa os headers são somente leitura.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar por que o middleware de erro precisa vir antes dos outros, por que o correlation id vem antes do portão, e por que o header não pode ser escrito depois do `next`.

**Desafios opcionais**

- **TODO-04:** registre um `app.Run(...)` terminal antes dos endpoints, veja quais testes quebram e remova.
- **TODO-05:** adicione um middleware de cronômetro que define `X-Elapsed-Ms` com `Response.OnStarting`. Por que ele não pode definir o header depois do `next`?

**Pré-requisitos:** Minimal APIs básicas, `async`/`await` e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. O app compila no estado inicial, e os testes dos TODOs obrigatórios falham até você completar `Program.cs` e `CorrelationIdMiddleware.cs`.

## Documentation Links

- [ASP.NET Core Middleware, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/middleware/) (doc)
- [Write custom ASP.NET Core middleware, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/middleware/write) (doc)
- [WebApplication and WebApplicationBuilder in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/webapplication) (doc)
- [Use multiple environments in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/environments) (doc)
- [Factory-based middleware activation, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/middleware/extensibility) (doc)
