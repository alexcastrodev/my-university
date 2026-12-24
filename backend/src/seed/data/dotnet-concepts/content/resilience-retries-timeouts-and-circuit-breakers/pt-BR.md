---
version: 1.1
updatedAt: 2026-12-24
title: "Resiliência: retries, timeouts e circuit breakers"
summary: "Uma linha fez a chamada sobreviver à falha do outro serviço. E também mandou o mesmo pedido três vezes. Como tentar de novo, desistir e parar de insistir, sem criar um problema maior."
---
## Objective

O outro serviço falhou duas vezes e voltou. Com uma linha a mais no meu cliente:

```csharp
.AddStandardResilienceHandler();
```

| | Sem ela | Com ela |
|---|---|---|
| `GET` | 503 | **200**, na terceira tentativa |
| `POST` | 503 | 200, mas o servidor recebeu o pedido **3 vezes** |

A primeira linha é o que todo mundo quer. A segunda é o que ninguém percebe até um cliente pagar três vezes.

Esta lição mostra as quatro ferramentas desse pacote, e como usá-las com segurança.

## Use Cases

- Chamar um serviço que às vezes falha por um instante.
- Impedir que um serviço lento pare a sua API.
- Decidir o que pode ser repetido.

## Deep Dive

Rodei tudo com o `Microsoft.Extensions.Http.Resilience` 10.11, que usa a biblioteca **Polly**, no .NET 10 e no 11.

### Ligando

```bash
dotnet add package Microsoft.Extensions.Http.Resilience
```

```csharp
builder.Services.AddHttpClient<GamesClient>(c => c.BaseAddress = new Uri("https://games.example"))
    .AddStandardResilienceHandler(o => o.Retry.DisableForUnsafeHttpMethods());
```

Com o `DisableForUnsafeHttpMethods`, o `POST` chegou **uma vez** só. Faça disso o seu padrão.

### 1. Tentar de novo

Por padrão são mais 3 tentativas, com uma espera que cresce e tem um pouco de acaso. Um serviço que nunca voltou levou **6,6 segundos** para dar erro, e recebeu 4 chamadas.

Ele tenta de novo em erros de conexão, em 5xx, em 408 e em 429. Um 404 é uma resposta, e não é repetido.

Para repetir um `POST` com segurança, o outro lado precisa [reconhecer o pedido repetido](rest-semantics-status-codes-and-idempotency), por uma chave.

### 2. Desistir

Há dois tempos:

| | Padrão | Vale para |
|---|---|---|
| De cada tentativa | 10 s | Uma chamada |
| Total | 30 s | Todas, com as esperas |

Pus 300 ms por tentativa e 2 repetições, contra um serviço lento. O erro veio em 1 segundo, depois de 3 chamadas, e se chama `TimeoutRejectedException`.

Pense em quem está esperando: se o navegador desiste em 10 segundos, 30 não servem para nada.

### 3. Parar de insistir

Se o serviço caiu, chamá-lo mais só piora. O **circuit breaker** (disjuntor) percebe e responde com erro na hora, sem chamar:

```text
chamadas 1 a 5    503                       o serviço recebeu 5
chamadas 6 e 7    BrokenCircuitException    ele não recebeu nada
depois de um tempo  200                     uma chamada testou, e deu certo
```

Por padrão ele só abre com **100 chamadas em 30 segundos** e 10% de falha. Em uma API com pouco movimento, nunca vai abrir. Reduza:

```csharp
o.CircuitBreaker.MinimumThroughput = 10;
o.CircuitBreaker.FailureRatio = 0.5;
```

### 4. Perguntar duas vezes

Se a primeira resposta demora, o *hedging* manda um segundo pedido e fica com o que chegar primeiro:

```csharp
.AddStandardHedgingHandler().Configure(o => o.Hedging.Delay = TimeSpan.FromMilliseconds(200));
```

O primeiro pedido levava 3 segundos. A resposta veio em **221 ms**, do segundo. Use só para leitura, e quando o outro lado aguenta mais chamadas.

### E quando tudo falha?

O usuário continua lá. Decida o que mostrar: uma cópia guardada, uma página sem aquela parte, ou uma mensagem clara. O pacote não faz isso por você.

## Trade-offs

- **Tentar de novo aumenta a carga quando o serviço está pior.** Se três serviços em cadeia tentam 4 vezes cada, um clique vira 64 chamadas. Repita em uma camada só.
- **Esconde problemas.** Tudo funciona, só que mais devagar. Acompanhe o número de repetições nas [métricas](opentelemetry-logs-metrics-and-traces).
- **Um handler só por cliente.** Pôr dois multiplica as tentativas.

## Lab

Neste lab você recebe dois clientes HTTP nomeados, `orders` e `catalog`, sem nenhuma resiliência. O seu trabalho é configurar o `Microsoft.Extensions.Http.Resilience` (Polly v8) neles e observar o que cada estratégia faz com o número de requisições que chegam ao servidor. A ideia central é sentir que retry, timeout e circuit breaker não são enfeites: cada um muda a contagem de chamadas, e configurados errado eles se atrapalham (um POST repetido pode criar três pedidos, um breaker que nunca abre não protege ninguém).

**O cenário**

Nada de rede nem servidor real. Os testes usam o `ScriptedHandler`, um `HttpMessageHandler` em processo que conta os acessos (`Hits`) e responde 503, fica pendurado ou se recupera sob demanda.

- `ResilienceClients.cs`: tudo o que você mexe fica aqui. `AddOrdersClient` e `ConfigureOrders` (retries e timeouts), `AddCatalogClient` e `ConfigureCatalog` (circuit breaker), e dois clientes opcionais, `pricing` e `strict`.

Leia com atenção os erros de validação que as opções lançam: eles fazem parte da lição (por exemplo, o `SamplingDuration` do breaker precisa ser pelo menos o dobro do timeout por tentativa, e `MaxRetryAttempts` não pode ser 0).

**O que você vai fazer, passo a passo**

1. **Ligar o handler padrão (TODO-00 e TODO-01).** Em `AddOrdersClient` e `AddCatalogClient`, adicione o standard resilience handler, configurado respectivamente por `ConfigureOrders` e `ConfigureCatalog`.
2. **Configurar os retries de `orders` (TODO-02 e TODO-03).** Permita 2 retries com atraso base de 10 ms (os testes precisam continuar rápidos) e nunca repita métodos inseguros como POST.
3. **Configurar os timeouts de `orders` (TODO-04).** Timeout por tentativa de 300 ms, timeout total de 5 s e `SamplingDuration` do breaker de 10 s, para satisfazer a regra de validação.
4. **Desligar o retry de GET em `catalog` (TODO-05).** O `MaxRetryAttempts` não pode ser 0: descubra o método que desativa os retries para um verbo, para o breaker enxergar cada falha uma vez só.
5. **Ajustar o circuit breaker (TODO-06).** Timeout por tentativa de 1 s, total de 5 s, e um breaker que abre depois de 5 chamadas quando pelo menos metade falhou em 10 s, ficando aberto por 1 s. O `MinimumThroughput` padrão é 100, e é por isso que ele nunca abriria nos testes.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar, olhando `Hits`, por que um GET que falha duas vezes chega a 3 acessos, por que um POST fica em 1, por que o circuito aberto lança `BrokenCircuitException` sem tocar o servidor e como ele fecha de novo depois que uma sonda dá certo.

**Desafios opcionais**

- **TODO-07:** em `pricing`, use `AddStandardHedgingHandler` (envia uma segunda requisição depois de 100 ms de silêncio, no máximo uma tentativa extra).
- **TODO-08:** em `strict`, monte um pipeline próprio com `AddResilienceHandler` chamado "strict": timeout externo de 1 s, depois um retry (3 tentativas, 50 ms) e um timeout interno de 300 ms. A ordem importa: a primeira estratégia adicionada é a mais externa.

**Pré-requisitos:** `IHttpClientFactory` e clientes nomeados (lab de HttpClient), idempotência dos métodos HTTP e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. No estado inicial os clientes não têm resiliência, então os testes que dependem de retry, timeout ou breaker falham até você completar os TODOs marcados em comentário em `ResilienceClients.cs`.

## Documentation Links

- [Build resilient HTTP apps: Key development patterns, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/resilience/http-resilience) (doc)
- [Introduction to resilient app development, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/resilience/) (doc)
- [Use the IHttpClientFactory, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/httpclient-factory) (doc)
- [Polly documentation: Retry strategy](https://www.pollydocs.org/strategies/retry.html) (doc)
- [Polly documentation: Circuit breaker strategy](https://www.pollydocs.org/strategies/circuit-breaker.html) (doc)
- [Polly documentation: Hedging strategy](https://www.pollydocs.org/strategies/hedging.html) (doc)
