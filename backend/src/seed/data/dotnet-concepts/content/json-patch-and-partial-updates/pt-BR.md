---
version: 1.1
updatedAt: 2026-12-24
title: "JSON Patch e Atualizações Parciais"
summary: "Um cliente mudou o próprio usuário para administrador, com uma requisição que a API aceitou. Como mudar só um campo com PATCH, e os três cuidados que ninguém toma por você."
---
## Objective

Um `PUT` manda o objeto inteiro. Para mudar só o e-mail, existe o `PATCH`, com uma lista de **operações**:

```json
[ { "op": "replace", "path": "/email", "value": "ana@new.io" } ]
```

Esse formato se chama **JSON Patch**. Liguei-o direto na classe do usuário, e mandei outro caminho:

```text
PATCH  [ {"op":"replace","path":"/isAdmin","value":true} ]
200    {"id":1,"name":"Ana","email":"ana@x.io","isAdmin":true}
```

O cliente escolhe o campo, e escolheu um que não deveria ser dele. Esta lição mostra como usar `PATCH` sem abrir essa porta.

## Use Cases

- Mudar um campo de um objeto grande.
- Acrescentar um item a uma lista, sem mandar a lista inteira.
- Mudar só se o valor ainda é o esperado.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com o pacote `Microsoft.AspNetCore.JsonPatch.SystemTextJson`.

### As operações

| `op` | O que faz |
|---|---|
| `replace` | Troca o valor |
| `add` | Acrescenta. Em uma lista, `/tags/-` é o fim |
| `remove` | Tira. Em uma propriedade, ela volta ao valor padrão |
| `copy`, `move` | De um caminho para outro |
| `test` | Só continua se o valor é aquele |

O cliente manda com `Content-Type: application/json-patch+json`. Com o `application/json` comum, recebi 415.

### Ele para no meio

Mandei duas operações. A segunda é um `test` que falha:

```json
[ { "op": "replace", "path": "/email", "value": "new@x.io" },
  { "op": "test",    "path": "/name",  "value": "Bob" } ]
```

A resposta foi 400, mas o e-mail **já tinha mudado**. O `ApplyTo` muda o objeto enquanto lê a lista, e não desfaz.

### Os três cuidados

```csharp
app.MapPatch("/users/{id}", (int id, JsonPatchDocument<UserPatch> patch) =>
{
    if (patch.Operations.Count > 20) return Results.BadRequest("Too many operations.");
    if (!users.TryGetValue(id, out var user)) return Results.NotFound();

    var copy = new UserPatch { Name = user.Name, Email = user.Email };      // 1. trabalhe em uma cópia

    var errors = new Dictionary<string, string[]>();
    patch.ApplyTo(copy, e => errors[e.Operation.path ?? "patch"] = [e.ErrorMessage]);
    if (errors.Count > 0) return Results.ValidationProblem(errors);

    var problems = new List<ValidationResult>();                            // 2. valide o resultado
    if (!Validator.TryValidateObject(copy, new ValidationContext(copy), problems, true))
        return Results.ValidationProblem(problems.ToDictionary(
            p => p.MemberNames.First(), p => new[] { p.ErrorMessage! }));

    user.Name = copy.Name!;                                                 // 3. só agora mude o de verdade
    user.Email = copy.Email!;
    return Results.Ok(user);
});

public class UserPatch
{
    [Required, MaxLength(20)] public string? Name { get; set; }
    [Required, EmailAddress] public string? Email { get; set; }
}
```

Com isso, repeti os ataques:

| Mandei | Resposta | O usuário mudou? |
|---|---|---|
| `/isAdmin` | 400, o campo não existe | Não |
| Nome bom e e-mail inválido | 400 | Não |
| Nome bom | 200 | Sim |

O segredo está no tipo: `JsonPatchDocument<UserPatch>`, e não `<User>`. O que não está em `UserPatch` não pode ser mudado.

O limite de operações é porque alguém pode mandar milhares de `copy` de algo grande, e acabar com a memória.

### Você precisa mesmo disso?

Muitas vezes, não. Uma rota específica é mais simples, e diz o que faz:

```csharp
app.MapPut("/users/{id}/email", (int id, ChangeEmail data) => ...);
```

O JSON Patch vale a pena quando o cliente muda muitos campos diferentes, ou listas.

Existe outro formato, o **JSON Merge Patch**, em que o cliente manda só o que mudou: `{"email": "new@x.io"}`. É mais natural, mas o ASP.NET Core não vem com ele. E cuidado se fizer à mão: com uma classe comum, "não mandou o campo" e "mandou `null`" viram a mesma coisa.

## Trade-offs

- **O `PATCH` nem sempre pode ser repetido**: acrescentar ao fim de uma lista duas vezes acrescenta dois.
- **Duas pessoas mudando ao mesmo tempo** podem sobrescrever uma à outra. Uma operação `test` ou um número de versão no banco protege.
- **Ele usa reflection**: a documentação não o recomenda com Native AOT.

## Documentation Links

- [JsonPatch in ASP.NET Core web API, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/web-api/jsonpatch) (doc)
- [What's new in ASP.NET Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
- [JsonPatchDocument<TModel> class, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.aspnetcore.jsonpatch.systemtextjson.jsonpatchdocument-1) (doc)
- [RFC 6902: JavaScript Object Notation (JSON) Patch, IETF](https://datatracker.ietf.org/doc/html/rfc6902) (doc)
- [RFC 7396: JSON Merge Patch, IETF](https://datatracker.ietf.org/doc/html/rfc7396) (doc)
