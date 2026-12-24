---
version: 1.2
updatedAt: 2026-12-24
title: "Diagnosticando produção com dotnet-trace, dotnet-dump e dotnet-gcdump"
summary: "Metade das requisições levava 1,2 segundo para fazer 0,1 de trabalho, e o processador estava parado. Como descobrir o que há de errado com um programa .NET em produção, sem pará-lo."
---
## Objective

Um endpoint espera 100 ms e responde. Com 300 pessoas ao mesmo tempo, medi antes e depois de trocar **uma palavra**:

| Código | Metade respondeu em | A mais lenta |
|---|---|---|
| `GetQuoteAsync().Result` | 1,19 s | 3,25 s |
| `await GetQuoteAsync()` | **0,10 s** | 0,13 s |

Como você descobriria isso em produção, sem depurador e sem reiniciar? O .NET tem ferramentas que olham um programa **enquanto ele roda**. Criei uma aplicação com quatro defeitos, e esta lição encontra cada um.

## Use Cases

- A aplicação está lenta, e ninguém sabe por quê.
- A memória só cresce.
- A aplicação travou.

## Deep Dive

Rodei tudo no Linux, no .NET 10 e no 11.

### Qual ferramenta usar?

| O que você vê | Comece com |
|---|---|
| Processador muito usado | `dotnet-stack` ou `dotnet-trace` |
| Memória crescendo | `dotnet-gcdump`, duas vezes |
| Lenta, com o processador parado | `dotnet-stack` |
| Travada | `dotnet-stack`, e depois `dotnet-dump` |

Para instalar e achar o número do processo:

```bash
dotnet tool install -g dotnet-stack      # o mesmo para trace, gcdump, dump, counters
dotnet-stack ps
```

Use o mesmo usuário que roda a aplicação.

### 1. Processador muito usado

O `dotnet-stack` mostra o que cada thread está fazendo agora:

```bash
dotnet-stack report -p 448
```

```text
CPU_TIME
Shop!Report.IsPrime(int32)
Shop!Report.Count(int32)
```

Rode três vezes. Se o mesmo método sempre aparece, ele é o culpado. O meu testava divisões além do necessário: ao corrigir, a requisição foi de 130 para 2 ms.

Para mais detalhe, grave por alguns segundos e abra o arquivo no speedscope.app:

```bash
dotnet-trace collect -p 448 --duration 00:00:00:10 --format speedscope
```

No resumo do `dotnet-trace`, os primeiros lugares costumam ser threads que estão **esperando**. Ignore os nomes com `Wait`, e procure os seus.

### 2. Memória que só cresce

Tire duas fotos, com um tempo entre elas, e compare as **contagens**:

```bash
dotnet-gcdump collect -p 448 -o one.gcdump
dotnet-gcdump collect -p 448 -o two.gcdump
dotnet-gcdump report two.gcdump
```

| Depois de | `byte[]` de 10 KB vivos |
|---|---|
| 2.000 requisições | 2.000 |
| 4.000 requisições | **4.000** |

Um para cada requisição: ninguém os solta. Para saber **quem** os segura, tire uma cópia completa da memória:

```bash
dotnet-dump collect -p 448 --type Heap -o app.dmp
dotnet-dump analyze app.dmp
> dumpheap -type OrderSession
> gcroot 00ffbf740ab6c8
```

```text
(strong handle)
  -> System.EventHandler (static variable: ...)
  -> System.EventHandler
  -> OrderSession
```

Um evento estático segurava tudo. Quem faz `+=` precisa fazer `-=`.

**Não confie em uma resposta zero.** O resultado acima é do .NET 11. No .NET 10.0.16, em Linux arm64, o mesmo comando respondeu `Found 0 unique roots` para um objeto que estava vivo. Se isso acontecer, as contagens das duas fotos continuam valendo: procure no código quem guarda aquele tipo.

### 3. Lenta, com o processador parado

É o caso do começo da lição. O `dotnet-stack` mostrou 93 threads, e **87 delas estavam paradas no mesmo lugar**:

```text
System.Threading.Tasks.Task.InternalWaitCore(...)
```

Elas esperam uma `Task` com `.Result` ou `.Wait()`. Não sobram threads para atender os outros. A correção é `await`, do começo ao fim.

### 4. Travada

Duas operações pegam os mesmos dois locks, em ordens opostas. Cada uma espera a outra para sempre. Em uma cópia da memória, o `syncblk` mostra quem segura cada lock:

```text
Index  MonitorHeld  Owning Thread
    5            3  1f23
    6            3  1f21
```

A correção é pegar os locks sempre na mesma ordem. Repare que a aplicação travada também **ignorou** o pedido para fechar (`SIGTERM`): só o `kill -9` funcionou.

### Em um contêiner

As ferramentas conversam por um arquivo em `/tmp`. Se a imagem não tem shell, use outro contêiner, compartilhando os processos e o `/tmp` do primeiro (no Kubernetes, `kubectl debug`). Não testei esta parte.

## Trade-offs

- **A cópia da memória tem tudo**: senhas, dados de clientes. Trate-a como um backup do banco.
- **Coletar tem um custo**: a cópia teve 364 MB, contra 0,9 MB do `gcdump`. E o `gcdump` força uma limpeza da memória. Comece pelo mais leve.
- **Se ninguém vai usar essas ferramentas**, desligue-as com `DOTNET_EnableDiagnostics=0`. A aplicação sumiu da lista.
- **Treine antes do incidente**: instale as ferramentas e teste o acesso em um dia normal.

## Documentation Links

- [dotnet-trace performance analysis utility, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-trace) (doc)
- [Investigate performance counters (dotnet-counters), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-counters) (doc)
- [Dump collection and analysis utility (dotnet-dump), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-dump) (doc)
- [Heap analysis tool (dotnet-gcdump), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-gcdump) (doc)
- [Inspect managed stack traces (dotnet-stack), Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/dotnet-stack) (doc)
- [Collect diagnostics in Linux containers, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/diagnostics/diagnostics-in-containers) (doc)
