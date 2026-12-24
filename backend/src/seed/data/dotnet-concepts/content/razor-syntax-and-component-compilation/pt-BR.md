---
version: 1.1
updatedAt: 2026-12-24
title: "Sintaxe Razor e Compilação de Componentes"
summary: "Um comentário escrito por um usuário trocou o título da minha página, por causa de uma palavra no código. Como o Razor mistura C# com HTML, o que protege você, e as armadilhas que o compilador só avisa."
---
## Objective

O **Razor** é o jeito de escrever C# no meio do HTML. Um `@` diz: "daqui em diante, é C#".

Ele também protege você. Alguém mandou este comentário para a minha página:

```html
<img src=x onerror="document.title='hacked'">
```

| Como mostrei | O que aconteceu |
|---|---|
| `@comment` | O texto apareceu na tela, e nada mais |
| `@((MarkupString)comment)` | O navegador o executou, e o título virou **hacked** |

`MarkupString` quer dizer "confie nisto, é HTML". Nunca use com o que um usuário escreveu.

## Use Cases

- Escrever os seus primeiros componentes.
- Entender um erro estranho em um arquivo `.razor`.
- Revisar o código de alguém, procurando falhas de segurança.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1.

### Um componente

Um componente é um pedaço da tela com um nome. Este é o `Card.razor`:

```razor
<div class="card">
    <h2>@Title</h2>
    @ChildContent
</div>

@code {
    [Parameter, EditorRequired] public string? Title { get; set; }
    [Parameter] public RenderFragment? ChildContent { get; set; }
}
```

E este é alguém usando:

```razor
<Card Title="Order 42">
    <p>Total: @total.ToString("0.00")</p>
    @if (total > 100)
    {
        <strong>Free shipping</strong>
    }
</Card>

@code {
    private decimal total = 120;
}
```

- o nome do arquivo vira o nome da tag: `<Card>`;
- `[Parameter]` recebe um valor de fora;
- `ChildContent` recebe o que você põe no meio.

### Por trás, tudo vira uma classe

Ao compilar, o `Card.razor` vira uma classe comum de C#, a `Card`. Por isso:

- o que está no `@code` são os campos e métodos dessa classe;
- `@if` e `@foreach` são C# de verdade, não uma linguagem especial;
- você pode pôr o código em um arquivo separado, `Card.razor.cs`, com `public partial class Card`.

Para ver a classe gerada, ponha `<EmitCompilerGeneratedFiles>true</EmitCompilerGeneratedFiles>` no projeto.

### O `@`

| Você escreve | Aparece |
|---|---|
| `@total` | o valor |
| `@(price * 2)` | o resultado da conta. Com espaços, precisa dos parênteses |
| `help@example.com` | o mesmo texto: ele sabe que é um e-mail |
| `@@home` | `@home` |

E `@* um comentário *@` não vai para o navegador. Um comentário de HTML, `<!-- -->`, vai.

### Armadilha 1: o nome errado não dá erro

Escrevi `<Crad Title="x" />` no lugar de `<Card>`. O projeto compilou, com um aviso, e a tela não mostrou o cartão:

```text
warning RZ10012: Found markup element with unexpected name 'Crad'.
```

E o nome precisa de letra maiúscula: `<card>` é só uma tag desconhecida do HTML. Transforme esse aviso em erro, no `.csproj`:

```xml
<WarningsAsErrors>$(WarningsAsErrors);RZ10012</WarningsAsErrors>
```

### Armadilha 2: o `for` e o clique

```razor
@for (var i = 0; i < 3; i++)
{
    var index = i;
    <button @onclick="() => last = index">@index</button>
}
```

Sem a linha `var index = i`, os três botões fazem a mesma coisa: quando alguém clica, o `for` já terminou, e o `i` vale 3. Com o `foreach`, isso não acontece.

O .NET 11 passou a avisar, com o `BL0014`. O .NET 10 não diz nada.

### Razor em dois lugares

| Arquivo | Onde |
|---|---|
| `.razor` | Componentes do Blazor, esta lição |
| `.cshtml` | Razor Pages e MVC |

O `@` é o mesmo, mas o resto não. O `@onclick` não existe no `.cshtml`.

## Trade-offs

- **C# demais no meio do HTML confunde.** Se uma conta tem mais de uma linha, leve-a para um método.
- **Componentes pequenos são fáceis de usar de novo**, mas não divida demais: cada um é mais um arquivo para abrir.
- **Se você precisa mesmo mostrar HTML de usuários** (de um editor de texto, por exemplo), limpe-o antes com uma biblioteca, como a `HtmlSanitizer`.

## Documentation Links

- [Razor syntax reference for ASP.NET Core, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/mvc/views/razor) (doc)
- [ASP.NET Core Razor components, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/) (doc)
- [ASP.NET Core Razor component rendering, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/rendering) (doc)
- [ASP.NET Core Razor SDK, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/razor-pages/sdk) (doc)
- [ASP.NET Core Razor component generic type support, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/blazor/components/generic-type-support) (doc)
