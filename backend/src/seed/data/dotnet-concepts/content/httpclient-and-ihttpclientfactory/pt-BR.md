---
version: 1.2
updatedAt: 2026-12-24
title: "HttpClient e IHttpClientFactory"
summary: "Mil chamadas deixaram mil conexões presas no sistema. Como chamar outro serviço a partir do .NET sem esgotar a máquina, e quais erros esperar."
---
## Objective

Chamei o mesmo endereço mil vezes, de dois jeitos:

| | Conexões presas no fim | Tempo |
|---|---|---|
| Um `HttpClient` novo por chamada | **1.000** | 327 ms |
| Um `HttpClient` só | 0 | 78 ms |

"Presa" é o estado `TIME_WAIT`: o sistema mantém a porta reservada por um tempo depois de fechar. As portas acabam. Em outro teste, no macOS, a chamada número 16.256 falhou porque não havia mais.

E é fácil cair nisso, porque `using var client = new HttpClient()` parece o jeito correto.

## Use Cases

- Chamar um serviço de pagamento, de entrega, ou outra API sua.
- Pôr a mesma chave em todas as chamadas a um serviço.
- Baixar um arquivo grande sem encher a memória.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, no Linux.

### O jeito recomendado

Faça uma classe para cada serviço que você chama, e registre:

```csharp
public class GamesClient(HttpClient http)
{
    public Task<Game?> GetAsync(int id, CancellationToken ct) =>
        http.GetFromJsonAsync<Game>($"/games/{id}", ct);
}

builder.Services.AddHttpClient<GamesClient>(c =>
    c.BaseAddress = new Uri("https://games.example"));
```

Agora peça o `GamesClient` no construtor ou na rota. Por trás há a **IHttpClientFactory**, que reaproveita as conexões. Mil chamadas com ela deixaram **zero** presas.

### Por que não só um cliente estático?

Ele resolve as portas, mas cria outro problema: nunca percebe que o endereço do serviço mudou (DNS). Simulei uma mudança:

| Cliente | Depois da mudança |
|---|---|
| Estático comum | Continua chamando o servidor antigo |
| Com um limite de 2 segundos | Vai para o novo |

Se você usa um cliente estático, ponha o limite:

```csharp
static readonly HttpClient Http = new(new SocketsHttpHandler
{
    PooledConnectionLifetime = TimeSpan.FromMinutes(2)
});
```

A fábrica já faz isso, a cada 2 minutos.

### A mesma coisa em todas as chamadas

Um `DelegatingHandler` é um [middleware](middleware-pipeline-and-program-cs) do que sai:

```csharp
public class KeyHandler : DelegatingHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        request.Headers.Add("X-Key", "abc");
        return base.SendAsync(request, ct);
    }
}

builder.Services.AddTransient<KeyHandler>();
builder.Services.AddHttpClient<GamesClient>(c => c.BaseAddress = new Uri("https://games.example"))
    .AddHttpMessageHandler<KeyHandler>();
```

Ele é reaproveitado entre requisições. Não guarde nele o usuário do momento.

### Quais erros podem acontecer

```csharp
try
{
    return await http.GetFromJsonAsync<Game>("/games/1", ct);
}
catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }     // quem chamou desistiu
catch (OperationCanceledException) { /* demorou demais */ }
catch (HttpRequestException e) when (e.StatusCode == HttpStatusCode.NotFound) { /* 404 */ }
catch (HttpRequestException) { /* sem conexão, ou outro status de erro */ }
```

- O tempo padrão é **100 segundos**. É muito: defina o `Timeout`, ou use o [pacote de resiliência](resilience-retries-timeouts-and-circuit-breakers).
- O `GetAsync` **não lança** em um 404 ou 500: confira o `StatusCode`. O `GetFromJsonAsync` lança.
- Se o serviço responde a palavra `null`, você recebe um objeto nulo, sem erro.

### Respostas grandes

Por padrão, o `GetAsync` espera o corpo inteiro. Para começar antes:

```csharp
using var response = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
await using var stream = await response.Content.ReadAsStreamAsync(ct);
```

Com um corpo de 1,5 segundo, o primeiro jeito voltou em 1.504 ms, e este em 505. O `using` é obrigatório aqui: sem ele, a conexão fica ocupada.

## Trade-offs

- **Não guarde um `GamesClient` em um singleton**: ele vive para sempre, e perde a mudança de endereço. Peça a `IHttpClientFactory` e crie um a cada uso.
- **Cookies**: a fábrica os compartilha entre as chamadas, e os perde ao renovar. Se você precisa deles, use um cliente próprio.
- **Uma classe por serviço é um arquivo a mais.** Em troca, os testes podem trocá-la, e o endereço fica em um lugar só.

## Lab

Neste lab você recebe um cliente tipado `GamesClient` que lança `NotImplementedException`, um `CorrelationIdHandler` que só repassa a requisição e um `AddGamesClient` que registra um cliente "pelado". O seu trabalho é configurar a factory do jeito que o código de produção deveria (endereço base, handler de saída, tempo de vida da conexão no pool, rotação de handler) e tratar as três formas de uma chamada terminar mais cedo: um 404, um timeout e um cancelamento. A ideia central é ver que o `HttpClient` é só a ponta de um pipeline de handlers gerenciado pela `IHttpClientFactory`.

**O cenário**

Nenhuma rede é usada: os testes trocam o handler primário por um fake em processo (`FakeHandler`), que devolve JSON, um status, ou fica pendurado para sempre.

- `ServiceCollectionExtensions.cs`: `AddGamesClient(baseAddress, timeout)`, com as constantes `ConnectionLifetime` (2 minutos) e `HandlerLifetime` (5 minutos).
- `CorrelationIdHandler.cs` (um `DelegatingHandler` com a constante `X-Correlation-Id`), `GamesClient.cs` (`GetGameAsync`, `ReadFirstLineAsync` e duas variantes opcionais) e `Game.cs` (o record `Game` e a `GameServiceTimeoutException`).

**O que você vai fazer, passo a passo**

1. **Configurar o cliente tipado (TODO-00).** Em `AddGamesClient`, defina `BaseAddress` e `Timeout` (padrão de 30 segundos).
2. **Plugar o handler de saída (TODO-01 e TODO-04).** Registre `CorrelationIdHandler` como transient e adicione-o com `AddHttpMessageHandler`. Depois, no próprio handler, acrescente o header `X-Correlation-Id` (um novo `Guid` no formato "N") a menos que a requisição já traga um, e repasse a requisição para a cadeia.
3. **Cuidar de conexões e handlers (TODO-02 e TODO-03).** Use um `SocketsHttpHandler` como handler primário com `PooledConnectionLifetime` igual a `ConnectionLifetime`, para uma mudança de DNS ser percebida, e faça a factory rotacionar o handler a cada `HandlerLifetime`.
4. **Implementar a chamada (TODO-05).** Em `GetGameAsync`, faça `GET /games/{id}`: devolva `null` para 404, lance exceção para qualquer outro status de falha e leia o JSON em um `Game` nos demais casos. Descarte a resposta.
5. **Separar timeout de cancelamento (TODO-06).** Um timeout do `HttpClient.Timeout` chega como `OperationCanceledException` que o chamador não pediu. Traduza-o para `GameServiceTimeoutException`, mas deixe um cancelamento pedido pelo `cancellationToken` seguir propagando sem alteração.
6. **Não esperar o corpo todo (TODO-07).** Em `ReadFirstLineAsync`, faça o GET sem bufferizar o corpo (`HttpCompletionOption`), cheque o status e devolva só a primeira linha do stream. O método tem de retornar antes de o corpo terminar de chegar.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar para que servem a rotação de handler e o tempo de vida da conexão, por que o timeout e o cancelamento do chamador são exceções parecidas mas precisam de tratamentos diferentes, e por que o `ReadFirstLineAsync` não pode usar a opção padrão que espera o corpo.

**Desafios opcionais**

- **TODO-08:** `StreamGamesAsync` com `GetFromJsonAsAsyncEnumerable`, entregando cada `Game` conforme é desserializado.
- **TODO-09:** uma sobrecarga de `GetGameAsync` com timeout por chamada, usando um `CancellationTokenSource` ligado ao token com `CancelAfter`, reportando `GameServiceTimeoutException`.

**Pré-requisitos:** `async`/`await` e `CancellationToken`, injeção de dependência (lifetimes) e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. No estado inicial os testes falham (o cliente lança `NotImplementedException`), e cada TODO está marcado em comentário no arquivo correspondente.

## Documentation Links

- [Use the IHttpClientFactory, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/httpclient-factory) (doc)
- [HttpClient guidelines for .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/networking/http/httpclient-guidelines) (doc)
- [Send a request using HttpClient, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/fundamentals/networking/http/httpclient) (doc)
- [HttpClient.Timeout, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.httpclient.timeout) (doc)
- [HttpCompletionOption, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.httpcompletionoption) (doc)
- [SocketsHttpHandler.PooledConnectionLifetime, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.socketshttphandler.pooledconnectionlifetime) (doc)
- [Make HTTP requests using IHttpClientFactory in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/http-requests) (doc)
- [SocketsHttpHandler.InitialHttp2MaxConcurrentStreams, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.socketshttphandler.initialhttp2maxconcurrentstreams) (doc)
