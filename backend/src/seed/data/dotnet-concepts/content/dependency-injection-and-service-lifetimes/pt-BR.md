---
version: 1.2
updatedAt: 2026-12-24
title: "Injeção de Dependência e Ciclos de Vida de Serviços"
summary: "Duas pessoas receberam os dados da mesma requisição, e só em produção. O que é injeção de dependência no .NET, quanto tempo cada objeto vive, e o erro que Development mostra e Production esconde."
---
## Objective

Um objeto deveria ser novo em cada requisição. Eu o guardei, sem perceber, dentro de outro que vive para sempre:

| Ambiente | O que aconteceu |
|---|---|
| `Development` | A aplicação **não abriu**, e explicou o erro |
| `Production` | Abriu. Duas requisições diferentes receberam o **mesmo** objeto |

Se nele estivesse o usuário logado, a segunda pessoa veria os dados da primeira.

Esta lição mostra como o .NET cria os seus objetos, e como escolher quanto tempo cada um vive.

## Use Cases

- Usar o banco em uma rota sem criar a conexão à mão.
- Trocar o e-mail de verdade por um falso nos testes.
- Compartilhar dados só dentro da mesma requisição.

## Deep Dive

Rodei os exemplos no .NET 10.0.16 e no 11.0.1.

### Pedir, e não criar

Esta classe cria o que usa, e ninguém consegue trocar:

```csharp
public class OrderService
{
    private readonly EmailSender _email = new("smtp.shop.com");
}
```

Esta **pede**, no construtor:

```csharp
public class OrderService(IEmailSender email) { /* ... */ }
```

Agora você diz uma vez só qual usar, antes do `Build`:

```csharp
builder.Services.AddSingleton<IEmailSender, SmtpEmailSender>();
builder.Services.AddScoped<OrderService>();

app.MapPost("/orders", (OrderService orders) => ...);
```

O .NET vê que a rota precisa de um `OrderService`, que ele precisa de um `IEmailSender`, e cria tudo. Isso é **injeção de dependência**.

### Quanto tempo cada um vive?

| Registro | Um objeto novo | Use para |
|---|---|---|
| `AddTransient` | Toda vez que alguém pede | Ajudantes pequenos, sem dados |
| `AddScoped` | **Em cada requisição** | Banco, dados do usuário |
| `AddSingleton` | Uma vez só | Caches, clientes HTTP |

Pedi um scoped duas vezes na mesma requisição: era o mesmo. Em outra requisição: um novo.

O `AddDbContext` já é scoped, e é de propósito: um contexto do EF Core não aceita dois usos ao mesmo tempo.

### O objeto que ficou preso

```csharp
builder.Services.AddScoped<RequestState>();
builder.Services.AddSingleton<Cache>();

class Cache(RequestState state) { }     // vive para sempre, e segura um de uma requisição
```

Em `Development`, o .NET confere isso ao abrir:

```text
Cannot consume scoped service 'RequestState' from singleton 'Cache'.
```

Em `Production` a conferência está desligada. Ligue-a sempre:

```csharp
builder.Host.UseDefaultServiceProvider(o =>
{
    o.ValidateScopes = true;
    o.ValidateOnBuild = true;
});
```

**A regra: quem vive muito não pode pedir quem vive pouco.**

### Fora de uma requisição

Uma tarefa que roda em segundo plano não tem requisição. Ela cria o próprio escopo:

```csharp
using var scope = app.Services.CreateScope();
var db = scope.ServiceProvider.GetRequiredService<StoreDb>();
```

Ao sair do `using`, tudo o que foi criado nele é fechado.

### Dois do mesmo tipo

Dê um nome a cada um:

```csharp
builder.Services.AddKeyedSingleton<IPayment, CardPayment>("card");
builder.Services.AddKeyedSingleton<IPayment, PixPayment>("pix");

app.MapPost("/pay", ([FromKeyedServices("pix")] IPayment payment) => ...);
```

## Trade-offs

- **Você não precisa de uma interface para tudo**: `AddScoped<OrderService>()` funciona. Crie uma quando há duas versões, ou quando você vai trocá-la em um teste.
- **Um singleton é usado por muitas requisições ao mesmo tempo**: não guarde nele um valor que muda, sem proteção.
- **Não peça o `IServiceProvider`** para procurar coisas dentro. Ele esconde do que a classe precisa, e o erro só aparece ao rodar.
- **O .NET fecha o que ele criou**, no fim da requisição. O que você mesmo criou e entregou com `AddSingleton(objeto)`, você fecha.

## Lab

Neste lab você recebe um conjunto de serviços de uma loja de jogos e um `AddGameStoreServices` que não registra nada, então todo teste que resolve um serviço falha. O seu trabalho é descobrir o tempo de vida que cada serviço precisa, registrar com o lifetime certo, corrigir a única classe que não pode ser singleton do jeito que está escrita e criar um scope à mão para código que roda fora de uma requisição. A ideia central é sentir o que transient, scoped e singleton significam na prática e o que é uma dependência cativa.

**O cenário**

Os testes montam o provider com `ValidateScopes` e `ValidateOnBuild` ligados, as mesmas checagens que o ASP.NET Core aplica em `Development`. Então um erro de lifetime vira exceção na hora de construir o provider.

- `Services.cs`: `RequestState` e `FakeDb` (cada um com um `Guid` próprio; `FakeDb` também sabe se foi semeado e descartado), `ISystemClock`/`SystemClock`, `ReceiptNumberGenerator`, o `CatalogReader` (que segura um `FakeDb`) e, para o opcional, `IPaymentGateway` com `StripeGateway` e `PaypalGateway`, e o `CheckoutService`.
- `ServiceRegistration.cs`: o `AddGameStoreServices`, vazio, com os TODOs de registro.
- `StartupTasks.cs`: `SeedDatabase(IServiceProvider root)`, que roda fora de qualquer requisição.

**O que você vai fazer, passo a passo**

1. **Registrar pelo tempo de vida (TODO-00, TODO-01 e TODO-02).** `RequestState` e `FakeDb` devem viver exatamente uma requisição (scoped). `ISystemClock` com `SystemClock` é sem estado e compartilhado por todos (singleton). `ReceiptNumberGenerator` deve entregar uma instância nova a cada pedido (transient).
2. **Provocar e consertar a dependência cativa (TODO-03).** Registre `CatalogReader` como singleton e rode os testes. Leia a exceção sobre o serviço scoped e então corrija a classe em `Services.cs`: faça-a depender de `IServiceScopeFactory`, criar um scope dentro de `Lookup()`, resolver o `FakeDb` desse scope e descartar o scope no fim. Assim cada consulta usa um `FakeDb` novo.
3. **Criar o scope à mão (TODO-04).** Em `StartupTasks.SeedDatabase`, crie um scope, resolva o `FakeDb` do provider do scope, chame `Seed()` e devolva a instância. O scope precisa ser descartado ao fim do método, o que também descarta o `FakeDb`.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar por que um singleton não pode segurar um serviço scoped, por que o provider de teste acusa isso já na construção, e por que o `FakeDb` devolvido por `SeedDatabase` aparece como semeado e já descartado.

**Desafios opcionais**

- **TODO-05:** registre `StripeGateway` e `PaypalGateway` como singletons com chave (`"stripe"` e `"paypal"`), `CheckoutService` como scoped, e faça o `CheckoutService` pedir o `"stripe"` com `[FromKeyedServices]`.
- **TODO-06:** desligue `ValidateOnBuild` e `ValidateScopes` no helper de teste e rode de novo. Qual teste ainda pega a dependência cativa?

**Pré-requisitos:** injeção por construtor, `IServiceCollection` e `IServiceProvider`, e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. No estado inicial nada está registrado, então os testes falham, e cada TODO está marcado em comentário em `ServiceRegistration.cs`, `Services.cs` e `StartupTasks.cs`.

## Documentation Links

- [Dependency injection in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/dependency-injection) (doc)
- [Dependency injection in .NET, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/dependency-injection) (doc)
- [Dependency injection guidelines, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/core/extensions/dependency-injection-guidelines) (doc)
- [Dependency injection in Minimal APIs, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding#explicit-parameter-binding) (doc)
- [Scrutor, assembly scanning and decoration for the built-in container](https://github.com/khellang/Scrutor) (doc)
