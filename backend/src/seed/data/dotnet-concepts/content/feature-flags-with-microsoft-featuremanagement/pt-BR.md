---
version: 1.1
updatedAt: 2026-12-24
title: "Feature flags com Microsoft.FeatureManagement"
summary: "Liberei a página nova para metade das pessoas, e a mesma pessoa viu a nova, depois a antiga, depois a nova. Como ligar e desligar funções sem publicar de novo, e liberá-las aos poucos do jeito certo."
---
## Objective

Uma **feature flag** é um interruptor de luz para uma função do sistema. O código novo vai para a produção desligado. Você o liga quando quer, para quem quer, e o desliga em segundos se algo dá errado.

O uso mais comum é liberar aos poucos: 10% das pessoas, depois 50%, depois todo mundo. Mas há dois jeitos de escolher os 50%, e um deles é uma armadilha. A mesma pessoa abriu a página 12 vezes:

| Filtro | O que ela viu (1 = nova) |
|---|---|
| `Percentage` | 0 1 1 1 0 0 1 0 0 0 1 0 |
| `Targeting` | 0 0 0 0 0 0 0 0 0 0 0 0 |

O primeiro joga uma moeda a **cada requisição**. O segundo escolhe **pessoas**, e cada uma vê sempre o mesmo.

## Use Cases

- Liberar uma mudança delicada aos poucos.
- Um botão de emergência: desligar o que está dando problema.
- Mostrar algo primeiro ao grupo de teste.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com a versão 4.8 do pacote.

### O mais simples

```bash
dotnet add package Microsoft.FeatureManagement.AspNetCore
```

No `appsettings.json`:

```json
{
  "feature_management": {
    "feature_flags": [
      { "id": "NewCheckout", "enabled": true }
    ]
  }
}
```

```csharp
builder.Services.AddFeatureManagement();

app.MapGet("/checkout", async (IVariantFeatureManager features, CancellationToken ct) =>
    await features.IsEnabledAsync("NewCheckout", ct) ? "new" : "old");
```

Mudei o arquivo com a aplicação rodando: o novo valor valeu em **0,3 segundo**, sem reiniciar.

### Fechando uma rota inteira

```csharp
using Microsoft.FeatureManagement.AspNetCore;

app.MapPost("/checkout/express", () => "express checkout").WithFeatureGate("Express");
```

Com a flag desligada, a resposta é **404**, como se a rota não existisse.

### Escolhendo pessoas

```json
{
  "id": "NewCheckout",
  "enabled": true,
  "conditions": {
    "client_filters": [
      {
        "name": "Microsoft.Targeting",
        "parameters": {
          "Audience": {
            "Users": [ "ana" ],
            "Groups": [ { "Name": "beta", "RolloutPercentage": 100 } ],
            "DefaultRolloutPercentage": 10
          }
        }
      }
    ]
  }
}
```

Leia assim: a Ana vê, o grupo `beta` inteiro vê, e 10% dos outros veem.

O pacote precisa saber quem está pedindo:

```csharp
public class UserTargeting(IHttpContextAccessor accessor) : ITargetingContextAccessor
{
    public ValueTask<TargetingContext> GetContextAsync()
    {
        var user = accessor.HttpContext!.User;
        return new(new TargetingContext
        {
            UserId = user.Identity?.Name ?? "",
            Groups = user.FindAll(ClaimTypes.Role).Select(c => c.Value)
        });
    }
}
```

```csharp
builder.Services.AddHttpContextAccessor();
builder.Services.AddFeatureManagement().WithTargeting<UserTargeting>();
```

Testei com 1.000 pessoas:

| Porcentagem | Pessoas com a nova | Quem tinha e perdeu |
|---|---|---|
| 50% | 508 | |
| Subi para 80% | 810 | **0** |

Quem entrou não sai. É disso que uma liberação aos poucos precisa.

E um detalhe: sem login, todo mundo tem o mesmo nome vazio, então todos veem o mesmo. Para visitantes, use um identificador guardado em um cookie.

### O nome errado

Pedi `NewChekout`, sem um `c`. A resposta: **false**. Nenhum erro. A função simplesmente nunca liga. Escreva os nomes em um lugar só:

```csharp
public static class Flags
{
    public const string NewCheckout = "NewCheckout";
}
```

### Tire o interruptor da parede

Cada flag dobra os caminhos do código: com 5, são 32 combinações. Quando a nova está boa para todo mundo:

1. apague o `if` e o código antigo;
2. publique;
3. apague a flag da configuração.

Nesta ordem. Ao contrário, a flag some, vira `false`, e o código antigo volta para todo mundo. Ao criar uma flag, já anote a data de tirá-la.

## Trade-offs

- **É um `if` em produção.** Teste os dois lados enquanto os dois existem.
- **Um arquivo serve só a uma aplicação.** Para um painel em que qualquer pessoa do time muda, existem serviços, como o [Azure App Configuration](/azure-dotnet-concepts/key-vault-and-app-configuration-in-dotnet).
- **Não é permissão.** Para "só gerentes podem fazer isto", use a [autorização](authentication-and-authorization-fundamentals). Uma flag é temporária.

## Documentation Links

- [Feature management overview, Microsoft Learn](https://learn.microsoft.com/en-us/azure/azure-app-configuration/feature-management-overview) (doc)
- [.NET feature management reference, Microsoft Learn](https://learn.microsoft.com/en-us/azure/azure-app-configuration/feature-management-dotnet-reference) (doc)
- [Quickstart: add feature flags to an ASP.NET Core app, Microsoft Learn](https://learn.microsoft.com/en-us/azure/azure-app-configuration/use-feature-flags-dotnet-core) (doc)
- [Use variant feature flags in an ASP.NET Core app, Microsoft Learn](https://learn.microsoft.com/en-us/azure/azure-app-configuration/use-variant-feature-flags-aspnet-core) (doc)
- [Microsoft.FeatureManagement.AspNetCore, NuGet](https://www.nuget.org/packages/Microsoft.FeatureManagement.AspNetCore) (doc)
- [Feature Toggles, Martin Fowler](https://martinfowler.com/articles/feature-toggles.html) (doc)
- [OpenFeature](https://openfeature.dev/) (doc)
