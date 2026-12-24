---
version: 1.2
updatedAt: 2026-12-24
title: "Value converters, value comparers e IDs fortemente tipados"
summary: "Adicionei uma etiqueta ao produto, salvei sem erro, e a etiqueta não estava lá. Como guardar os seus próprios tipos no banco, e os casos em que o EF Core se perde."
---
## Objective

```csharp
product.Tags.Add("b");
await db.SaveChangesAsync();
```

Fiz isso com três produtos. A única diferença era o jeito de guardar a lista no banco:

| Jeito | O que ficou no banco |
|---|---|
| Conversor, sem comparador | **a** (o "b" se perdeu) |
| Conversor com comparador | a, b |
| Sem conversor | a, b |

Um **conversor** é um tradutor: no seu código há um `Email`, e no banco há um texto. Ele traduz na ida e na volta.

É muito útil. Mas um tradutor só repete palavras. Ele não sabe comparar, ordenar ou olhar dentro por você. É daí que vêm os erros.

## Use Cases

- Impedir que alguém passe o número do cliente onde se esperava o do produto.
- Guardar o e-mail sempre em minúsculas.
- Guardar um `enum` no banco.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### Os seus tipos, em um lugar só

```csharp
public readonly record struct ProductId(Guid Value)
{
    public static ProductId New() => new(Guid.CreateVersion7());
}

public readonly record struct Email(string Text);

public class ProductIdConverter()
    : ValueConverter<ProductId, Guid>(id => id.Value, value => new ProductId(value));

public class EmailConverter()
    : ValueConverter<Email, string>(email => email.Text.ToLowerInvariant(), text => new Email(text));
```

```csharp
protected override void ConfigureConventions(ModelConfigurationBuilder builder)
{
    builder.Properties<ProductId>().HaveConversion<ProductIdConverter>();
    builder.Properties<Email>().HaveConversion<EmailConverter>();
}
```

Com isso, todo `Email` de toda tabela é traduzido. Salvei `Ana@X.com`, e procurei `ANA@x.COM`: achou, porque a busca também passa pelo tradutor.

E o `ProductId`? Com números comuns, `Pay(customerId, productId)` aceita os dois trocados, e ninguém percebe. Com tipos, **o compilador não deixa**.

### A lista que perdeu a etiqueta

Para saber o que mudou, o EF Core compara o valor atual com uma cópia. Sem saber copiar a sua lista, ele guarda **a mesma**. Então compara a lista com ela própria, e conclui: "nada mudou".

A solução é ensiná-lo a comparar e a copiar:

```csharp
builder.Property(p => p.Tags).HasConversion(
    tags => string.Join(",", tags),
    text => text.Split(',', StringSplitOptions.RemoveEmptyEntries).ToList(),
    new ValueComparer<List<string>>(
        (a, b) => a!.SequenceEqual(b!),
        tags => tags.Aggregate(0, (hash, tag) => HashCode.Combine(hash, tag)),
        tags => tags.ToList()));
```

Mas para listas de textos ou números, há algo melhor: **não escreva um conversor**. O EF Core já as guarda sozinho, e não comete esse erro. Era a terceira linha da tabela.

E tipos que não mudam, como `record struct`, não têm esse problema.

### O `enum` como texto

```csharp
builder.Property(o => o.Status).HasConversion<string>();
```

Fica fácil de ler no banco. Mas veja o que acontece com `New, Paid, Shipped, Delivered`:

| | Esperado | Recebido |
|---|---|---|
| Ordenar | New, Paid, Shipped, Delivered | **Delivered, New, Paid, Shipped** |
| `Status >= Paid` | Paid, Shipped, Delivered | **Paid, Shipped** |

O banco compara as **letras**. `Delivered` começa com D, e ficou de fora.

Se você vai ordenar ou comparar, guarde como número (é o padrão). Se quer texto, compare com `==`, ou com uma lista: `wanted.Contains(o.Status)`.

### Olhar dentro não funciona

```csharp
db.Customers.Where(c => c.Email.Text.Contains("x"))
```

Dá o erro "could not be translated". Para o banco é só um texto, e ele não conhece `.Text`. Se você precisa procurar pelas partes, use um [tipo complexo](json-columns-and-complex-types), que guarda cada parte em uma coluna.

### O número que veio zerado

Com `int` ou `Guid`, o EF Core gera a chave sozinho. Com um tipo seu, não gerou:

```text
ProductId { Value = 00000000-0000-0000-0000-000000000000 }
```

O primeiro produto é salvo com isso. O segundo dá erro. Crie o número você mesmo, no construtor: `Id = ProductId.New()`.

## Trade-offs

- **Tipos para as chaves custam código.** Você também precisa ensiná-los ao JSON da API e às rotas. Valem a pena em um sistema grande, com muitas chaves fáceis de trocar.
- **Um valor vazio não passa pelo conversor.** `null` no banco é `null` no código, sempre.
- **Mudar um conversor não muda o que já está salvo.** As linhas antigas ficam no formato antigo. Faça uma [migration](ef-core-migrations-workflow).

## Documentation Links

- [Value conversions, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/value-conversions) (doc)
- [Value comparers, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/value-comparers) (doc)
- [Model bulk configuration, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/bulk-configuration) (doc)
- [What's new in EF Core 7, value generation for guarded keys, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-7.0/whatsnew) (doc)
- [SQLite value generation, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/value-generation) (doc)
- [Parameter binding in Minimal API apps, Microsoft Learn](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/minimal-apis/parameter-binding?view=aspnetcore-10.0) (doc)
