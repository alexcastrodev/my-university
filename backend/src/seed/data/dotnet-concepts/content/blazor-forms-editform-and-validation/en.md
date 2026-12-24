---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

My order has a name and an address. The address has the rule "the city is required". I sent the form with the city empty:

| In `Program.cs` | Result |
|---|---|
| Nothing | **Saved** |
| `builder.Services.AddValidation();` | `Type the city.` |

Blazor checks the fields of the main object. But the address is **another object inside it**, and without this line nobody opens this box to look.

## Use Cases

- Making a registration or order form.
- Showing an error that only the database knows, such as "this name is taken".
- Validating a list of items inside an order.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with a real browser.

### The rules

They stay in the class, in a `.cs` file (if you put it inside the `.razor`, the validation of what is inside does not work):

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

`[ValidatableType]` goes on the main class, and .NET finds the others. On .NET 10, take out the marked `using`: with it, my project did not compile.

### The screen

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

- `EditForm` is the form. `OnValidSubmit` only runs if everything is right;
- `DataAnnotationsValidator` is who reads the rules. Without it, nothing is checked;
- `@bind-Value` connects the field to the property;
- `ValidationMessage` shows the error of that field.

There are ready fields for each type: `InputNumber`, `InputDate`, `InputSelect`, `InputCheckbox`.

### The error that only the server knows

"This name is taken" does not fit in an attribute: you need to ask the database. That is what `ValidationMessageStore` is for. It is a notebook of errors that is yours.

I sent `ana`, and the error appeared next to the field. When I changed the name, it disappeared, and I could save. The line of `OnFieldChanged` is what erases it. Without it, the error would stay there, and the form would never be valid again.

But two people can send the same name at the same moment. The final guarantee is a **unique index** in the database.

### When does each rule run?

- When **leaving the field**, the rules of that field run.
- When **sending**, all of them run.

A rule that compares two fields (the end date after the beginning) goes in `IValidatableObject`, and only appears when sending.

### The screen is not a lock

If an API also receives this order, it needs to check it again. Anybody can call the API without passing through the form. The good news: with `AddValidation`, the same class and the same rules work in both. See [validation in APIs](input-validation-in-minimal-apis).

### Double clicks

While it saves, disable the button. Otherwise, two quick clicks create two orders.

## Trade-offs

- **For complicated rules**, attributes get confusing. Put them in a method, or use a library such as FluentValidation.
- **In `InteractiveServer`, each check goes to the server.** On a slow network, the error takes a little to appear.
- **A static page also has forms**, with some differences: see [static pages](blazor-static-ssr-and-enhanced-navigation).

## Lab

In this lab you get a Razor class library with two forms that do not validate anything yet: the `Signup` model has no rules, the `EditForm` has no validator and no submit handlers, the custom attribute accepts everything and no server error is ever shown. Your job is to wire all of that up. The core idea is to see a Blazor form as three separate pieces (the model, the `EditContext` and the components that read them) and exercise it without a browser.

**The scenario**

`SignupForm` edits a `Signup` (name, age, email, plan, terms) and `UsernameForm` edits a user name that the "server" may reject as already taken. The tests render the components with bUnit and fill the inputs with `Change(...)`, like a browser `change` event. No browser, JavaScript or SignalR.

- `Signup.cs`: the model, also an `IValidatableObject`.
- `SignupForm.razor`: the `EditForm` with `InputText`, `InputNumber`, `InputSelect` and `InputCheckbox`.
- `NoBannedWordsAttribute.cs`: a custom `ValidationAttribute` (`root` and `system` are banned).
- `UsernameModel.cs` and `UsernameForm.razor`: the user name form, with the `IsTaken` parameter.
- `LabFieldCssClassProvider.cs`: the per-field CSS class provider.

**What you will do, step by step**

1. **Declare the rules on the model (TODO-00).** In `Signup`, `Name` required with 3 to 10 characters, `Age` from 18 to 120, `Email` that looks like an email, and in `Validate` a result `admin is reserved.` for member `Name` when it is `admin` (ignoring case).
2. **Wire the `EditForm` (TODO-01).** In `SignupForm.razor`, add `<DataAnnotationsValidator />` and connect `OnValidSubmit="HandleValid"` and `OnInvalidSubmit="HandleInvalid"`. Check what the tests say about when the `IValidatableObject` rule runs (field change or submit) and why they accept the terms before expecting it. Also read the `OnSubmit` test: why can it not be combined with the other two callbacks?
3. **Write the attribute (TODO-02).** In `NoBannedWordsAttribute`, reject a value equal (ignoring case) to one of `Banned`, with the message `{value} is banned.` attached to `validationContext.MemberName`.
4. **Show a server-side error (TODO-03).** In `UsernameForm.razor`, create a `ValidationMessageStore`, clear the edited field's messages in `OnFieldChanged` (calling `NotifyValidationStateChanged`) and, in `Save`, if `IsTaken(name)` is true add `{name} is already taken.`, notify and return without saving. Why must you clear them yourself?
5. **Style from the state (TODO-04).** In `LabFieldCssClassProvider`, return `pristine`, `touched bad` or `touched ok`, and register the provider on the `SignupForm` `EditContext` with `SetFieldCssClassProvider`.

**How you know you are done**

`dotnet test` is all green. You should be able to explain why the model rule only appears on submit (and only after the property rules pass), why typing text into a number input is a binding error that keeps the old value, and why the store messages do not disappear on their own.

**Optional challenges**

The bonus tests carry `[Trait("Category", "Bonus")]` and fail until you do these items. To run only the required work, use `dotnet test --filter "Category!=Bonus"`.

- **TODO-05:** show `<p class="dirty">Unsaved changes</p>` while `ctx.IsModified()` is true and call `ctx.MarkAsUnmodified()` after a valid save.
- **TODO-06:** make the terms mandatory with `[Range(typeof(bool), "true", "true", ErrorMessage = "You must accept the terms.")]` on `Signup.Terms`. Why does the bool need this trick instead of `[Required]`?

**Prerequisites:** basic Razor components (`@code`, `[Parameter]`, `EventCallback`), data annotations (`[Required]`, `[Range]`, `IValidatableObject`) and the .NET 10 SDK (the tests use bUnit 2.11.3, restored from nuget.org).

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. Each TODO is marked in a comment in the code, and the tests for the required TODOs fail until you implement them.

## Documentation Links

- [ASP.NET Core Blazor forms validation, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/forms/validation) (doc)
- [ASP.NET Core Blazor forms overview, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/forms/) (doc)
- [ASP.NET Core Blazor input components, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/forms/input-components) (doc)
- [What's new in ASP.NET Core 10, Blazor form validation, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/release-notes/aspnetcore-10.0) (doc)
- [Validation in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding#validation-support-in-minimal-apis) (doc)
