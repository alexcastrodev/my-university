---
version: 1.1
updatedAt: 2026-12-24
---
## Objective

A list of guests has a note field for each one. I wrote a note for each person, and then clicked on "invert the order":

| | Line of C | Line of B | Line of A |
|---|---|---|---|
| Without `@key` | note of **A** | note of B | note of **C** |
| With `@key` | note of C | note of B | note of A |

No error appeared. Blazor used the same lines again and changed only the names, like somebody who changes the name tags on the desks, but leaves the drawers where they were.

To avoid surprises such as this, you need to know when a component is born, when it changes, and when it dies.

## Use Cases

- Deciding where to put the code that loads the data.
- Understanding why the screen did not update.
- Correcting a list that mixes the data.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with a real browser, in the `InteractiveServer` mode.

### The life of a component

| Moment | Method | Use it to |
|---|---|---|
| It was born | `OnInitializedAsync` | load what does not depend on parameters |
| It received values | `OnParametersSetAsync` | load what depends on them |
| It is already on the screen | `OnAfterRenderAsync` | call JavaScript, start a timer |
| It went away | `Dispose` | stop timers, leave events |

In the interactive modes, it lives twice: first the "photo", and then the living one. See [the render modes](blazor-render-modes-and-hosting-models). In the photo, `OnAfterRender` does not run.

And the screen appears **before** the data arrives. My log showed: born, drew the screen, and only 300 ms later the data. So always handle the "still loading".

### Error 1: a list without a key

```razor
@foreach (var guest in guests)
{
    <li @key="guest.Id">@guest.Name <input placeholder="notes" /></li>
}
```

`@key` tells who is who. Use the identifier of the item, and never the position. It is necessary when the lines keep something: a field, a mark, an animation.

### Error 2: loading in the wrong place

```razor
@inject ProductService Products

<p>@(product ?? "Loading...")</p>

@code {
    [Parameter] public int Id { get; set; }
    private int loadedId;
    private string? product;

    protected override async Task OnParametersSetAsync()
    {
        if (Id == loadedId) return;
        loadedId = Id;
        product = await Products.FindAsync(Id);
    }
}
```

When the `Id` changes from 1 to 2, the component is **not** born again. Only `OnParametersSet` runs. If the search is in `OnInitialized`, the screen stays with product 1.

And why the `if`? Because `OnParametersSet` does not mean "it changed". My component with a list as a parameter received this call on each click in **another** button of the page. Without the `if`, it would be a query to the database on each click.

### Error 3: warning the parent with an `Action`

The child needs to tell the parent that somebody clicked. Use `EventCallback`:

```razor
<button @onclick="() => OnBuy.InvokeAsync(Id)">Buy</button>

@code {
    [Parameter] public int Id { get; set; }
    [Parameter] public EventCallback<int> OnBuy { get; set; }
}
```

```razor
<BuyButton Id="42" OnBuy="id => cart.Add(id)" />
<p>In the cart: @cart.Count</p>

@code {
    private readonly List<int> cart = [];
}
```

I compared the two ways, with the parent counting the clicks:

| Click by | Value on the screen of the parent |
|---|---|
| `EventCallback` | 1 |
| `Action` | still 1 |
| `Action` | still 1 |
| `EventCallback` | **4** |

With `Action`, the number changed in the memory, but nobody told the screen of the parent.

### Error 4: updating from outside

A timer runs in another thread. When calling `StateHasChanged` from there, I received:

```text
The current thread is not associated with the Dispatcher. Use InvokeAsync()...
```

`InvokeAsync` puts the work in the right queue:

```razor
@implements IDisposable

<p>@now.ToString("HH:mm:ss")</p>

@code {
    private DateTime now = DateTime.Now;
    private Timer? timer;

    protected override void OnAfterRender(bool firstRender)
    {
        if (firstRender)
            timer = new Timer(_ => InvokeAsync(Tick), null, 0, 1000);
    }

    private void Tick()
    {
        now = DateTime.Now;
        StateHasChanged();
    }

    public void Dispose() => timer?.Dispose();
}
```

And `Dispose` stops the timer. Without it, the timer continues running on the server after the person has closed the page.

### Do I need `StateHasChanged`?

Almost never. After a click, Blazor already updates the screen alone. You only need it when the change comes **from outside**: a timer, or a message from another service.

## Trade-offs

- **`@key` in everything is not necessary.** For a list that only shows texts, it makes no difference.
- **Many small components warn each other a lot.** If a value has to go down five levels, use a `CascadingValue`, or a service.
- **`OnAfterRender` runs after each drawing.** If it changes something and calls `StateHasChanged` without looking at `firstRender`, it never stops.

## Lab

In this lab you get a Razor class library with several small components, each with a deliberate gap. Your job is to fill those gaps until the tests pass. The core idea is to make the Blazor component lifecycle visible and correct: the order of the hooks, the two renders of an async `OnInitializedAsync`, parameters that report back to the parent with `EventCallback<T>`, reloading only when a parameter really changed, cascading values, and code that wakes up outside the renderer's dispatcher.

**The scenario**

A set of teaching components, rendered in memory by the tests with bUnit (no browser, no JavaScript, no SignalR). Async work is driven by a `TaskCompletionSource` that the test completes, never by a delay.

- `LifecycleProbe.razor`: records in the `CallLog` every hook that runs.
- `AsyncLoader.razor`: shows "Loading..." while it waits for an `IDataSource`.
- `SelectableCard.razor` and `CardPicker.razor`: a card that notifies its parent, and the parent that shows the choice.
- `ProductView.razor`: loads a product name by `ProductId` and also receives a mutable `List<int>` (`Tags`).
- `ThemedLabel.razor`: a label whose class depends on a theme.
- `Ticker.razor`: counts events from a `TickSource`, which can fire on any thread.

**What you will do, step by step**

1. **Log the hooks (TODO-00).** In `LifecycleProbe`, override `SetParametersAsync` (calling the base), `OnInitialized`, `OnInitializedAsync`, `OnParametersSet`, `OnParametersSetAsync`, `OnAfterRender` and `OnAfterRenderAsync`, adding one entry to `Log` in each. Use the real `firstRender` value. You will see that on the second render the initialization hooks do not run again.
2. **Load asynchronously (TODO-01).** In `AsyncLoader`, override `OnInitializedAsync`, `await Source.LoadAsync()` and keep the result in `data`. The component renders "Loading..." at the first `await` and again when the task completes.
3. **Send events back to the parent (TODO-02).** In `SelectableCard`, mark `Name` with `[EditorRequired]` and make the button invoke the `EventCallback<string>` with the name (`@onclick`). Notice why `CardPicker` refreshes on its own: an `EventCallback` re-renders the owner of the callback.
4. **Reload only when the id changed (TODO-03).** In `ProductView`, the `List<int>` makes `OnParametersSet` run on every parent render. Compare `ProductId` with `loadedId` and call the service only when it really changed.
5. **Read the cascading theme (TODO-04).** In `ThemedLabel`, receive the theme with a `[CascadingParameter]` and use it in the class (`label-dark`, `label-light`...). Without a cascading value the class stays `label-light`.
6. **Wake up outside the renderer (TODO-05).** In `Ticker`, move the state change and `StateHasChanged` inside `InvokeAsync`, and unsubscribe in `Dispose`. Without it the test that raises the event from a background thread breaks, and the component leaks its subscription.

**How you know you are done**

`dotnet test` is all green. You should be able to explain the hook order on the first and second render, why `ProductView` cannot trust `OnParametersSet` to detect a change, and why an event coming from another thread must go through `InvokeAsync`.

**Optional challenges**

- **TODO-06:** in `Badge`, capture undeclared attributes with `CaptureUnmatchedValues = true` in a `Dictionary<string, object>?` and apply them on the `span` with `@attributes`.
- **TODO-07:** in `CounterBox`, override `ShouldRender` to skip the render when only `Other` changed, and confirm that `OnParametersSet` still runs.

**Prerequisites:** async/await and `TaskCompletionSource` in C#, Razor components (`[Parameter]`, `@code`) and the .NET 10 SDK.

**How to run it:** clone the repository, go into the lab folder and run `dotnet test`. The library already compiles; the tests for the required TODOs fail until you fill in each component, and each TODO is marked in a comment in the `.razor` file itself.

## Documentation Links

- [ASP.NET Core Razor component lifecycle, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/lifecycle) (doc)
- [ASP.NET Core Razor component rendering, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/rendering) (doc)
- [ASP.NET Core Blazor event handling and EventCallback, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/event-handling) (doc)
- [ASP.NET Core Blazor cascading values and parameters, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/cascading-values-and-parameters) (doc)
- [Prerender ASP.NET Core Razor components, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/prerender) (doc)
