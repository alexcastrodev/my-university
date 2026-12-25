---
version: 1.1
updatedAt: 2026-12-25
title: "EF.Functions e a Tradução Específica de Cada Banco"
summary: "Alguém digitou 50% na busca, e apareceu um produto chamado 500 Bags. Como buscar texto com o EF Core sem surpresas: maiúsculas, acentos, caracteres especiais e o índice que leva a busca de 16 ms para 0,4 ms."
---
## Objective

Uma loja tem o produto `Café Preto`. Procurei por ele de cinco jeitos:

| Busca | Achou? |
|---|---|
| `p.Name.Contains("café")` | **Não** |
| `p.Name.ToLower().Contains("café")` | Sim |
| `EF.Functions.ILike(p.Name, "%café%")` | Sim |
| `EF.Functions.ILike(p.Name, "%cafe%")` | **Não** |
| O mesmo `ILike`, com `Unaccent` | Sim |

O EF Core traduz o seu C# para SQL, e quem compara o texto é o **banco**, com as regras dele. É como falar por um intérprete: a ideia chega, mas os detalhes seguem a outra língua.

Esta lição mostra como dizer exatamente o que você quer.

## Use Cases

- A caixa de busca de uma página.
- Uma busca que funciona na sua máquina e falha em produção.
- Usar uma função que só o seu banco tem.

## Deep Dive

Rodei no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18. No SQL Server e no SQLite as regras de maiúsculas são outras, então teste no mesmo banco da produção.

### Maiúsculas e acentos

No PostgreSQL, `Contains` e `==` diferenciam `Café` de `café`. O `ILike` não. O `I` é de *insensitive*.

As pessoas digitam sem acento. Para aceitar os dois, tire os acentos dos dois lados:

```csharp
db.Products.Where(p => EF.Functions.ILike(
    EF.Functions.Unaccent(p.Name),
    EF.Functions.Unaccent("%cafe%")));
```

O `Unaccent` precisa da extensão de mesmo nome, que aparece mais abaixo.

### Os caracteres especiais

No `ILike`, `%` quer dizer "qualquer coisa" e `_` quer dizer "qualquer letra". Se o usuário digita um deles, a busca muda:

| O usuário digitou `50%` | Resultado |
|---|---|
| Texto colocado direto | `50% Off`, **`500 Bags`** |
| Texto limpo | `50% Off` |

Não é um ataque, porque o texto vai como parâmetro. É só uma resposta errada. Limpe antes:

```csharp
public static class Search
{
    public static string Contains(string text) =>
        "%" + text.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";
}
```

```csharp
var found = await db.Products
    .Where(p => EF.Functions.ILike(p.Name, Search.Contains(text), "\\"))
    .ToListAsync();
```

O `Contains` comum já faz isso por você.

E um texto vazio acha **tudo**. Decida o que a sua página faz nesse caso.

### O índice

Pus 300 mil produtos na tabela:

| Busca | Sem índice | Índice comum | Índice certo |
|---|---|---|---|
| `Contains` | 16 ms | 16 ms | **0,4 ms** |
| `ILike` com `%` nas duas pontas | 65 ms | não medi | **0,4 ms** |
| `StartsWith` | 8,5 ms | 8,5 ms | **0,8 ms** |

O índice comum não ajudou em nenhuma delas. Uma lista telefônica em ordem alfabética não ajuda a achar quem tem "silva" no meio do nome. Cada busca precisa do seu tipo:

```csharp
modelBuilder.HasPostgresExtension("pg_trgm");
modelBuilder.HasPostgresExtension("unaccent");

// Para Contains e ILike
modelBuilder.Entity<Product>()
    .HasIndex(p => p.Name)
    .HasMethod("gin")
    .HasOperators("gin_trgm_ops");

// Para StartsWith
modelBuilder.Entity<Product>()
    .HasIndex(p => p.Code)
    .HasOperators("text_pattern_ops");
```

O primeiro corta o texto em pedaços de 3 letras. Ele ocupou 37 MB, e o comum 19 MB. Para o texto de artigos, use a [busca textual](full-text-search-with-ef-core).

### Os seus métodos C#

O EF Core só sabe traduzir o que conhece. Um método seu dentro do `Where` dá erro:

```text
The LINQ expression ... could not be translated.
```

Mas no último `Select` ele funciona, porque roda no seu programa, com o que o banco devolveu.

Se o banco tem a função de que você precisa, apresente-a ao EF Core, dentro do `DbContext`:

```csharp
[DbFunction("initcap", IsBuiltIn = true)]
public static string InitCap(string text) => throw new NotSupportedException();
```

```csharp
db.Products.Where(p => ShopDb.InitCap(p.Name) == "Café Preto");
```

O corpo nunca roda. Ele só existe para o C# compilar.

## Trade-offs

- **O `EF.Functions` prende você ao banco.** O `ILike` só existe no PostgreSQL. É um preço aceitável, mas deixe essas consultas juntas.
- **Cada índice deixa a gravação um pouco mais lenta.** Crie só os das buscas que as pessoas fazem de verdade.
- **Uma ordem aleatória lê a tabela inteira.** `OrderBy(p => EF.Functions.Random())` levou 23 ms para escolher 3 entre 300 mil. Serve para tabelas pequenas.

## Documentation Links

- [Function mappings, SQLite provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/functions) (doc)
- [Function mappings, SQL Server provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/functions) (doc)
- [User-defined function mapping, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/user-defined-function-mapping) (doc)
- [DbFunctionsExtensions.Like, API reference, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.entityframeworkcore.dbfunctionsextensions.like) (doc)
- [DbFunctionsExtensions.Random, API reference, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.entityframeworkcore.dbfunctionsextensions.random) (doc)
- [How queries work, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/how-query-works) (doc)
- [Client vs. server evaluation, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/client-eval) (doc)
- [What's new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
- [Translations, Npgsql Entity Framework Core provider](https://www.npgsql.org/efcore/mapping/translations.html) (doc)
