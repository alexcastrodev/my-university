---
version: 1.0
updatedAt: 2026-12-23
title: "Cancelamento, Timeouts e Relato de Progresso"
summary: "CancellationToken e IProgress<T> são contratos que dependem da cooperação do código. Medido no .NET 11: trabalho que ignora o token, WaitAsync que não para nada, como saber quem cancelou, e o Progress<T> que em console entregou 999 de 1.000 relatos depois do fim."
---
## Objective

Uma operação longa deve duas coisas a quem a iniciou: um jeito de **parar** e um jeito de **saber até onde foi**. O C# tem um tipo para cada uma, `CancellationToken` e `IProgress<T>`, e os dois são contratos: nada acontece se o código no meio não cooperar.

O mau uso é comum o bastante para ser estudado. Okur e colegas analisaram 1.378 aplicações de código aberto para ver como desenvolvedores usam, bem e mal, as construções assíncronas do C#, e criaram ferramentas para corrigir os erros mais frequentes.

Este concept cobre o que costuma dar errado: trabalho que ignora o token, um timeout que não para nada, não saber quem cancelou, e progresso que chega atrasado e fora de ordem. As saídas vêm do .NET 11.

## Use Cases

- **Um botão Cancelar** em uma importação ou relatório.
- **Um limite de tempo** para uma operação, sem confundi-lo com a desistência do usuário.
- **Uma barra de progresso** em uma aplicação de console, desktop ou web.
- **Escrever um método de biblioteca** que outros possam cancelar.

## Deep Dive

### Cancelar é um pedido

Um cálculo de 1 segundo, com o token cancelado aos 200 ms:

| Código | Resultado |
|---|---|
| recebe o token e nunca olha para ele | terminou, em 1.003 ms |
| chama `ThrowIfCancellationRequested()` no laço | cancelado, aos 207 ms |

`Task.Run(work, token)` só evita **começar** se o token já estiver cancelado. Depois disso, depende do código:

```csharp
long Process(ReadOnlySpan<Row> rows, CancellationToken ct)
{
    long total = 0;
    for (var i = 0; i < rows.Length; i++)
    {
        if ((i & 1023) == 0) ct.ThrowIfCancellationRequested();
        total += rows[i].Value;
    }
    return total;
}
```

Em I/O, passe o token para cada chamada assíncrona. Em um cálculo, verifique a cada tantos itens: com frequência suficiente para responder rápido, e raramente o bastante para não pesar.

### `WaitAsync` desiste de esperar, e o trabalho continua

```csharp
await work.WaitAsync(TimeSpan.FromMilliseconds(100));
```

```
TimeoutException em 100 ms, trabalho terminou = False
depois:             600 ms, trabalho terminou = True
```

`WaitAsync` limita **quanto você espera**. O trabalho continuou usando CPU até o fim. Use para código que não aceita um token, e prefira o token sempre que houver.

### Quem cancelou?

A desistência do usuário e o fim do seu limite de tempo chegam como a mesma exceção, `OperationCanceledException`. Pedem respostas diferentes: na primeira não há a quem responder, e na segunda você tem um erro a relatar. Olhe para o token de quem chamou:

```csharp
async Task<string> CallAsync(CancellationToken caller)
{
    using var linked = CancellationTokenSource.CreateLinkedTokenSource(caller);
    linked.CancelAfter(TimeSpan.FromSeconds(2));
    try
    {
        return await FetchAsync(linked.Token);
    }
    catch (OperationCanceledException) when (!caller.IsCancellationRequested)
    {
        throw new TimeoutException("The service did not respond in 2 seconds.");
    }
}
```

O cancelamento de quem chamou sobe sem alteração, que é o que quem está acima espera.

### O `using` que evita um vazamento

Uma fonte ligada se registra no token pai. Se o pai vive tanto quanto a aplicação (um token de desligamento, por exemplo), cada uma que não é descartada fica lá:

| 100.000 fontes ligadas | Memória retida |
|---|---|
| sem `Dispose` | 14 MB |
| com `using` | 11 KB |

### Progresso: o `Progress<T>` não chama você na hora

```csharp
var progress = new Progress<int>(v => Console.WriteLine(v));
await Task.Run(() => Work(progress));
```

O `Progress<T>` foi feito para interfaces gráficas: ele captura o `SynchronizationContext` de onde foi criado e entrega lá, para que o callback possa mexer na tela. Em um console ou no ASP.NET Core não há esse contexto, e cada relato vai para o thread pool. Com 1.000 relatos:

```
recebidos antes de o trabalho retornar     1
recebidos depois                         999
fora de ordem                              7 vezes
último valor recebido                      1
```

A barra terminaria mostrando **1**. Se você precisa de ordem, implemente a interface, que tem um método só:

```csharp
sealed class SyncProgress<T>(Action<T> handler) : IProgress<T>
{
    public void Report(T value) => handler(value);
}
```

```
último valor recebido   999
atrasados                 0
```

Aqui o callback roda na thread que faz o trabalho, e um callback lento atrasa o trabalho.

### Escrever um método que outros possam usar

```csharp
public async Task ImportAsync(
    Stream source,
    IProgress<ImportProgress>? progress = null,
    CancellationToken cancellationToken = default)
{
    // ...
    progress?.Report(new ImportProgress(done, total));
}

public readonly record struct ImportProgress(int Done, int Total);
```

O token vem por último, e o progresso antes dele, os dois opcionais. Relate em intervalos razoáveis: 100 vezes no total bastam para uma barra, e um relato por linha em um arquivo com milhões afoga quem recebe.

## Trade-offs

- **Onde parar de olhar o token.** Depois do ponto sem volta (um pagamento enviado, um commit em andamento), cancelar deixa o estado pela metade. Dali em diante, passe `CancellationToken.None`.
- **Cancelamento não é erro.** Não o registre como falha. Encheria os alertas com usuários fechando a aba.
- **Um callback em `token.Register` pode explodir na mão de quem cancela.** Uma exceção dentro dele saiu de `Cancel()` como `AggregateException`. Mantenha esses callbacks curtos e sem exceções.
- **`async void` e progresso não combinam.** Um callback assíncrono no `Progress<T>` é `async void`: ninguém espera por ele nem vê a exceção. Para algo assíncrono, use um `Channel<T>`.

## Documentation Links

- [A Study and Toolkit for Asynchronous Programming in C#, Okur, Hartveld, Dig e van Deursen, ICSE 2014](https://www.ideals.illinois.edu/items/45821/bitstreams/145699/data.pdf) (paper)
- [Cancellation in managed threads, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/standard/threading/cancellation-in-managed-threads) (doc)
- [Progress(T) class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.progress-1) (doc)
- [Task.WaitAsync, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/system.threading.tasks.task.waitasync) (doc)
