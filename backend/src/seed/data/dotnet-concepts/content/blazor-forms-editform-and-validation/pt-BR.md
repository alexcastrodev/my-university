---
version: 1.1
updatedAt: 2026-12-24
title: "Formulários no Blazor: EditForm e Validação"
summary: "O formulário disse que estava tudo válido, e salvou um pedido sem cidade. A regra existia, mas ninguém a leu. Como fazer formulários no Blazor, e a linha que faltava."
---
## Objective

O meu pedido tem um nome e um endereço. O endereço tem a regra "a cidade é obrigatória". Enviei o formulário com a cidade vazia:

| No `Program.cs` | Resultado |
|---|---|
| Nada | **Salvou** |
| `builder.Services.AddValidation();` | `Type the city.` |

O Blazor confere os campos do objeto principal. Mas o endereço é **outro objeto dentro dele**, e sem essa linha ninguém abre essa caixa para olhar.

## Use Cases

- Fazer um formulário de cadastro ou de pedido.
- Mostrar um erro que só o banco conhece, como "este nome já está em uso".
- Validar uma lista de itens dentro de um pedido.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com um navegador de verdade.

### As regras

Ficam na classe, em um arquivo `.cs` (se você a puser dentro do `.razor`, a validação do que está dentro não funciona):

```csharp
using System.ComponentModel.DataAnnotations;
using Microsoft.Extensions.Validation;   // only on .NET 11

[ValidatableType]
public class OrderForm
{
    [Required, MinLength(3)] public string? Name { get; set; }
    public Address Address { get; set; } = new();
}

public class Address
{
    [Required(ErrorMessage = "Type the city.")] public string? City { get; set; }
}
```

O `[ValidatableType]` vai na classe principal, e o .NET acha as outras. No .NET 10, tire o `using` marcado: com ele, o meu projeto não compilou.

### A tela

```razor
@page "/order"
@rendermode InteractiveServer

<EditForm EditContext="context" OnValidSubmit="SaveAsync">
    <DataAnnotationsValidator />

    <InputText @bind-Value="form.Name" />
    <ValidationMessage For="() => form.Name" />

    <InputText @bind-Value="form.Address.City" />
    <ValidationMessage For="() => form.Address.City" />

    <button type="submit">Save</button>
</EditForm>
<p>@result</p>

@code {
    private readonly OrderForm form = new();
    private EditContext context = null!;
    private ValidationMessageStore serverErrors = null!;
    private string? result;

    protected override void OnInitialized()
    {
        context = new EditContext(form);
        serverErrors = new ValidationMessageStore(context);
        context.OnFieldChanged += (_, e) => serverErrors.Clear(e.FieldIdentifier);
    }

    private async Task SaveAsync()
    {
        if (await IsTakenAsync(form.Name!))
        {
            serverErrors.Add(context.Field(nameof(form.Name)), "This name is taken.");
            context.NotifyValidationStateChanged();
            return;
        }
        result = "Saved!";
    }

    private static Task<bool> IsTakenAsync(string name) => Task.FromResult(name == "ana");
}
```

- `EditForm` é o formulário. O `OnValidSubmit` só roda se está tudo certo;
- `DataAnnotationsValidator` é quem lê as regras. Sem ele, nada é conferido;
- `@bind-Value` liga o campo à propriedade;
- `ValidationMessage` mostra o erro daquele campo.

Há campos prontos para cada tipo: `InputNumber`, `InputDate`, `InputSelect`, `InputCheckbox`.

### O erro que só o servidor conhece

"Este nome já está em uso" não cabe em um atributo: você precisa perguntar ao banco. Para isso existe o `ValidationMessageStore`. É um caderno de erros que é seu.

Enviei `ana`, e o erro apareceu ao lado do campo. Quando mudei o nome, ele sumiu, e consegui salvar. A linha do `OnFieldChanged` é o que o apaga. Sem ela, o erro ficaria ali, e o formulário nunca mais seria válido.

Mas duas pessoas podem enviar o mesmo nome no mesmo instante. A garantia final é um **índice único** no banco.

### Quando cada regra roda?

- Ao **sair do campo**, rodam as regras daquele campo.
- Ao **enviar**, rodam todas.

Uma regra que compara dois campos (a data final depois da inicial) vai em `IValidatableObject`, e só aparece ao enviar.

### A tela não é uma fechadura

Se uma API também recebe esse pedido, ela precisa conferir de novo. Qualquer um pode chamar a API sem passar pelo formulário. A boa notícia: com o `AddValidation`, a mesma classe e as mesmas regras funcionam nos dois. Veja [validação em APIs](input-validation-in-minimal-apis).

### Cliques duplos

Enquanto salva, desabilite o botão. Senão, dois cliques rápidos criam dois pedidos.

## Trade-offs

- **Para regras complicadas**, os atributos confundem. Ponha-as em um método, ou use uma biblioteca como a FluentValidation.
- **No `InteractiveServer`, cada conferência vai ao servidor.** Em uma rede lenta, o erro demora um pouco para aparecer.
- **Uma página estática também tem formulários**, com algumas diferenças: veja [páginas estáticas](blazor-static-ssr-and-enhanced-navigation).

## Lab

Neste lab você recebe uma biblioteca Razor com dois formulários que ainda não validam nada: o modelo `Signup` não tem regras, o `EditForm` não tem validador nem handlers de submit, o atributo customizado aceita tudo e nenhum erro de servidor aparece. O seu trabalho é ligar tudo isso. A ideia central é enxergar um formulário Blazor como três peças separadas (o modelo, o `EditContext` e os componentes que os leem) e exercitá-lo sem navegador.

**O cenário**

`SignupForm` edita um `Signup` (nome, idade, email, plano, termos) e `UsernameForm` edita um nome de usuário que o "servidor" pode recusar por já estar em uso. Os testes renderizam os componentes com bUnit e preenchem os campos com `Change(...)`, como um evento `change` do navegador. Sem navegador, JavaScript ou SignalR.

- `Signup.cs`: o modelo, também `IValidatableObject`.
- `SignupForm.razor`: o `EditForm` com `InputText`, `InputNumber`, `InputSelect` e `InputCheckbox`.
- `NoBannedWordsAttribute.cs`: um `ValidationAttribute` customizado (`root` e `system` são proibidos).
- `UsernameModel.cs` e `UsernameForm.razor`: o formulário do nome de usuário, com o parâmetro `IsTaken`.
- `LabFieldCssClassProvider.cs`: o provedor de classes CSS por campo.

**O que você vai fazer, passo a passo**

1. **Declarar as regras no modelo (TODO-00).** Em `Signup`, `Name` obrigatório com 3 a 10 caracteres, `Age` de 18 a 120, `Email` com formato de email, e no `Validate` um resultado `admin is reserved.` para o membro `Name` quando for `admin` (ignorando maiúsculas).
2. **Ligar o `EditForm` (TODO-01).** Em `SignupForm.razor`, adicione `<DataAnnotationsValidator />` e conecte `OnValidSubmit="HandleValid"` e `OnInvalidSubmit="HandleInvalid"`. Veja o que os testes dizem sobre quando a regra do `IValidatableObject` roda (mudança de campo ou submit) e por que aceitam os termos antes de esperá-la. Leia também o teste de `OnSubmit`: por que ele não combina com os outros dois callbacks?
3. **Escrever o atributo (TODO-02).** Em `NoBannedWordsAttribute`, rejeite um valor igual (ignorando maiúsculas) a um de `Banned`, com a mensagem `{value} is banned.` ligada a `validationContext.MemberName`.
4. **Mostrar um erro de servidor (TODO-03).** Em `UsernameForm.razor`, crie um `ValidationMessageStore`, limpe as mensagens do campo editado em `OnFieldChanged` (chamando `NotifyValidationStateChanged`) e, no `Save`, se `IsTaken(name)` for verdadeiro, adicione `{name} is already taken.`, notifique e saia sem salvar. Por que é você quem precisa limpar?
5. **Estilizar pelo estado (TODO-04).** Em `LabFieldCssClassProvider`, devolva `pristine`, `touched bad` ou `touched ok`, e registre o provedor no `EditContext` do `SignupForm` com `SetFieldCssClassProvider`.

**Como saber que terminou**

`dotnet test` fica todo verde. Você deve conseguir explicar por que a regra do modelo só aparece no submit (e só depois que as regras das propriedades passam), por que digitar texto num campo numérico é um erro de binding que mantém o valor antigo, e por que as mensagens da store não somem sozinhas.

**Desafios opcionais**

Os testes bônus têm `[Trait("Category", "Bonus")]` e falham até você fazer estes itens. Para rodar só o obrigatório, use `dotnet test --filter "Category!=Bonus"`.

- **TODO-05:** mostre `<p class="dirty">Unsaved changes</p>` enquanto `ctx.IsModified()` for verdadeiro e chame `ctx.MarkAsUnmodified()` após um save válido.
- **TODO-06:** torne os termos obrigatórios com `[Range(typeof(bool), "true", "true", ErrorMessage = "You must accept the terms.")]` em `Signup.Terms`. Por que o bool precisa desse truque em vez de `[Required]`?

**Pré-requisitos:** componentes Razor básicos (`@code`, `[Parameter]`, `EventCallback`), data annotations (`[Required]`, `[Range]`, `IValidatableObject`) e o .NET 10 SDK (os testes usam bUnit 2.11.3, restaurado do nuget.org).

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Cada TODO está marcado em comentário no código, e os testes dos TODOs obrigatórios falham até você implementá-los.

## Documentation Links

- [ASP.NET Core Blazor forms validation, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/forms/validation) (doc)
- [ASP.NET Core Blazor forms overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/forms/) (doc)
- [ASP.NET Core Blazor input components, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/forms/input-components) (doc)
- [What's new in ASP.NET Core 10, Blazor form validation, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
- [Validation in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding#validation-support-in-minimal-apis) (doc)
