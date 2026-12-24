---
version: 1.1
updatedAt: 2026-12-24
title: "Autorização Externa com OpenFGA ou OPA no ASP.NET Core"
summary: "Uma lista de mil documentos levou mais de meio segundo só perguntando o que a pessoa podia ver. Como tirar as regras de permissão da aplicação, com OPA ou OpenFGA, e o que fazer quando eles não respondem."
---
## Objective

"Quem pode ver este documento?" No começo, é um `if` no código. Depois são cinco serviços com o mesmo `if`, cada um um pouco diferente.

A solução é pôr as regras em **um lugar só**, para o qual todos os serviços perguntam: "a Bia pode ler o documento 30?". Ele responde sim ou não.

Isso tem um preço: cada pergunta passa pela rede. Perguntei quais de 1.000 documentos a Ana podia ver:

| Como perguntei | Tempo |
|---|---|
| Um por um, 1.000 perguntas | **663 ms** |
| "Quais a Ana pode ver?", 1 pergunta | **3 ms** |

## Use Cases

- Vários serviços com as mesmas regras de permissão.
- Compartilhamento, como no Google Drive: com uma pessoa, com um time, com uma pasta.
- Mudar uma regra sem publicar a aplicação de novo.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com o OPA 1.23.3 e o OpenFGA 1.23.1 em contêineres.

### Você precisa disso?

Se você tem **uma** aplicação, não. As [políticas do ASP.NET Core](authentication-and-authorization-fundamentals) bastam, são mais rápidas e não caem.

### Dois jeitos de pensar

| | OPA | OpenFGA |
|---|---|---|
| A pergunta | "os dados obedecem à regra?" | "existe um caminho entre os dois?" |
| Exemplo | mesmo departamento, antes das 18h | a Ana está no time, o time edita o documento |
| Quem guarda os dados | você manda na pergunta | ele guarda |
| Bom para | regras da empresa | compartilhamento |

### Uma regra no OPA

Ela é escrita em uma linguagem própria, a Rego:

```text
package docs

default allow := false

allow if input.resource.owner == input.user

allow if {
	input.action == "read"
	input.resource.department == input.department
}
```

Ou seja: a dona pode tudo, e quem é do mesmo departamento pode ler.

### Perguntando do .NET

```csharp
public record Document(int Id, string Owner, string Department);
public record CanRead : IAuthorizationRequirement;

public class Pdp(HttpClient http)
{
    public async Task<bool> AllowsAsync(string user, string department, string action, Document document, CancellationToken ct)
    {
        var input = new { user, department, action, resource = new { owner = document.Owner, department = document.Department } };
        var response = await http.PostAsJsonAsync("v1/data/docs/allow", new { input }, ct);
        response.EnsureSuccessStatusCode();
        var answer = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
        return answer.TryGetProperty("result", out var allowed) && allowed.GetBoolean();
    }
}

public class DocumentHandler(Pdp pdp, ILogger<DocumentHandler> logger) : AuthorizationHandler<CanRead, Document>
{
    protected override async Task HandleRequirementAsync(AuthorizationHandlerContext context, CanRead requirement, Document document)
    {
        try
        {
            var user = context.User;
            if (await pdp.AllowsAsync(user.Identity!.Name!, user.FindFirstValue("department")!, "read", document, default))
                context.Succeed(requirement);
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            logger.LogError(e, "Authorization service unavailable");      // sem Succeed, a resposta é 403
        }
    }
}
```

```csharp
builder.Services.AddHttpClient<Pdp>(c =>
{
    c.BaseAddress = new Uri("http://opa:8181");
    c.Timeout = TimeSpan.FromMilliseconds(300);
});
builder.Services.AddTransient<IAuthorizationHandler, DocumentHandler>();
```

A rota não sabe que o OPA existe. Ela usa a autorização normal do ASP.NET Core:

```csharp
app.MapGet("/documents/{id}", async (int id, ClaimsPrincipal user, AppDbContext db, IAuthorizationService authorization) =>
{
    var document = await db.Documents.FindAsync(id);
    if (document is null) return Results.NotFound();

    var result = await authorization.AuthorizeAsync(user, document, new CanRead());
    return result.Succeeded ? Results.Ok(document) : Results.Forbid();
});
```

### Quando ele não responde

Esta é a decisão mais importante. No código acima, sem resposta, ninguém entra:

| OPA | Bia, que pode | Eva, que não pode |
|---|---|---|
| Funcionando | 200 | 403 |
| Fora do ar | 403 | 403 |
| Travado | 403, em 0,3 s | 403, em 0,3 s |

É ruim para a Bia, mas o contrário seria pior: durante a falha, **todo mundo veria tudo**. E sem o limite de 300 ms, o travado seguraria cada requisição por muito tempo.

### O erro silencioso

Digitei errado o endereço da regra. O OPA respondeu **200**, com `{}`. Ele não diz que a regra não existe: só não traz o `result`. Por isso o código trata "não veio" como "não".

### Compartilhamento no OpenFGA

Você descreve as relações:

```text
type user

type team
  relations
    define member: [user]

type document
  relations
    define editor: [user, team#member]
    define viewer: [user, team#member] or editor
```

E escreve fatos: "a Ana é membro do time de vendas", "o time de vendas edita o documento 30". Quando perguntei se a Ana podia **ver** o documento 30, ele respondeu sim. Ninguém escreveu isso: ele seguiu o caminho.

### Listas

Nunca pergunte item por item. Use o `ListObjects`, que responde de uma vez tudo que a pessoa pode ver, e filtre no banco. Ele tem um máximo, de 1.000 por padrão, e não avisa quando corta.

### Cuidado com o cache

Guardar as respostas por alguns segundos deixa tudo mais rápido. Mas, nesse tempo, quem **perdeu** o acesso continua entrando. Escolha um tempo curto, e não use cache no que é sensível.

## Trade-offs

- **É mais um servidor que não pode cair.** Rode-o ao lado de cada aplicação, ou tenha mais de uma cópia.
- **No OpenFGA, os fatos precisam acompanhar o seu banco.** Se você tira uma pessoa do time e esquece de contar a ele, ela continua entrando.
- **Descobrir "por que foi negado?" é mais difícil.** Ligue o registro das decisões.

## Documentation Links

- [Resource-based authorization in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/resourcebased) (doc)
- [Policy-based authorization in ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/security/authorization/policies) (doc)
- [Filters in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/min-api-filters) (doc)
- [OpenFGA .NET SDK, GitHub](https://github.com/openfga/dotnet-sdk) (doc)
- [Perform a check, OpenFGA](https://openfga.dev/docs/getting-started/perform-check) (doc)
- [Relationship queries: Check, BatchCheck, ListObjects, OpenFGA](https://openfga.dev/docs/interacting/relationship-queries) (doc)
- [Query consistency modes, OpenFGA](https://openfga.dev/docs/interacting/consistency) (doc)
- [Contextual tuples, OpenFGA](https://openfga.dev/docs/interacting/contextual-tuples) (doc)
- [Conditions, OpenFGA](https://openfga.dev/docs/modeling/conditions) (doc)
- [Configure OpenFGA, OpenFGA](https://openfga.dev/docs/getting-started/setup-openfga/configure-openfga) (doc)
- [OPA REST API, Open Policy Agent](https://www.openpolicyagent.org/docs/rest-api) (doc)
- [OPA bundles, Open Policy Agent](https://www.openpolicyagent.org/docs/management-bundles) (doc)
- [OPA decision logs, Open Policy Agent](https://www.openpolicyagent.org/docs/management-decision-logs) (doc)
- [OPA WebAssembly, Open Policy Agent](https://www.openpolicyagent.org/docs/wasm) (doc)
- [Zanzibar: Google's Consistent, Global Authorization System, Google Research](https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/) (doc)
