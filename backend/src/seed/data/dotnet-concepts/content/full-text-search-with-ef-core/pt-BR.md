---
version: 1.2
updatedAt: 2026-12-25
title: "Busca full-text com EF Core: SQL Server, PostgreSQL e SQLite"
summary: "Procurar uma palavra em 100 mil artigos levou 414 ms do jeito comum, e 1 ms com a busca textual. Ela também acha correr quando o texto diz correndo. Como usar com o EF Core, e o que ela não encontra."
---
## Objective

Um site com 100 mil artigos. Alguém procura uma palavra:

| Jeito | Tempo |
|---|---|
| `ILike(a.Body, "%framework%")` | 414 ms |
| Busca textual | **1,0 ms** |

O primeiro lê todos os artigos. O segundo funciona como o índice no fim de um livro: para cada palavra, uma lista das páginas em que ela aparece.

E ela entende palavras, não só letras. Procurei por `correr`. Ela achou um artigo que diz "corro" e outro que diz "correndo". O jeito comum não achou nenhum.

## Use Cases

- A busca de um blog, de uma loja ou de uma central de ajuda.
- Ordenar os resultados por relevância.
- Trocar um `Contains` lento em textos longos.

## Deep Dive

Rodei a parte do PostgreSQL no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18. A parte do SQL Server vem da documentação e do SQL que o EF Core gera. Não rodei em um servidor.

### No PostgreSQL

A classe ganha uma coluna para a busca:

```csharp
public class Article
{
    public int Id { get; set; }
    public string Title { get; set; } = "";
    public string Body { get; set; } = "";
    public NpgsqlTsVector Search { get; set; } = null!;
}
```

E o modelo diz como preenchê-la:

```csharp
modelBuilder.Entity<Article>()
    .HasGeneratedTsVectorColumn(a => a.Search, "portuguese", a => new { a.Title, a.Body })
    .HasIndex(a => a.Search)
    .HasMethod("GIN");
```

O banco mantém essa coluna atualizada por conta própria, a cada mudança. Você nunca escreve nela.

### Buscando

```csharp
var found = await db.Articles
    .Where(a => a.Search.Matches(EF.Functions.WebSearchToTsQuery("portuguese", text)))
    .OrderByDescending(a => a.Search.Rank(EF.Functions.WebSearchToTsQuery("portuguese", text)))
    .Select(a => a.Title)
    .Take(20)
    .ToListAsync();
```

O `Matches` filtra, e o `Rank` põe os melhores primeiro. O `WebSearchToTsQuery` aceita o que as pessoas digitam:

| Digitado | O que faz |
|---|---|
| `tempo contra` | Tem as duas palavras, em qualquer ordem |
| `"contra o tempo"` | Tem a frase exata |
| `corro -café` | Tem a primeira, e não a segunda |
| `framework and (` | Não acha nada, mas não falha |

A última linha importa. Existe outra função, a `ToTsQuery`, que **deu erro** com esse mesmo texto. Com o que vem do usuário, prefira a `WebSearchToTsQuery`.

Um detalhe: escreva a função **dentro** da consulta, como acima. Colocada antes em uma variável, não funciona.

### O que ela não encontra

| Busca | Resultado |
|---|---|
| `cafe`, e o texto tem `Café` | Achou |
| `dado`, e o texto tem `dados` | Achou |
| `fram`, e o texto tem `framework` | **Nada** |
| `de` | **Nada** |
| `frameworks`, e o texto tem `framework` | **Não achou** |

Três motivos:

- Ela procura **palavras inteiras**. Para mostrar resultados enquanto a pessoa digita, use `ToTsQuery("portuguese", "fram:*")`, só com letras no texto.
- Palavras muito comuns, como `de`, são ignoradas.
- Escolhi o dicionário de português, e ele não conhece o plural de uma palavra inglesa. Escolha a língua **dos textos**.

### No SQL Server

O EF Core 11 cria o índice pelo modelo:

```csharp
modelBuilder.HasFullTextCatalog("ftCatalog");

modelBuilder.Entity<Article>()
    .HasFullTextIndex(a => new { a.Title, a.Body })
    .UseKeyIndex("PK_Articles")
    .UseCatalog("ftCatalog");

modelBuilder.Entity<Article>().Property(a => a.Body).HasColumnType("nvarchar(max)");
```

A última linha evita uma armadilha. Sem ela, as colunas do índice viram `nvarchar(450)`, e o seu artigo teria um limite de 450 caracteres.

Para buscar, use `EF.Functions.FreeText(a.Body, text)`. Para ordenar por relevância, o EF Core 11 tem o `FreeTextTable`.

No SQLite, o motor se chama FTS5, e o EF Core não tem nada pronto para ele: você escreve o SQL.

## Trade-offs

- **O índice ocupa espaço.** Com os meus textos de palavras aleatórias, ele ficou maior que a tabela: 174 MB contra 156 MB. Em textos reais as palavras se repetem, e ele tende a ser menor.
- **Ela não perdoa erros de digitação.** Para `framwork`, veja o [índice de trigramas](ef-core-functions-and-database-specific-translation) ou um motor de busca separado.
- **Um motor de busca separado é mais um sistema para cuidar**, e mais uma cópia dos dados. Comece com o banco. Veja [a comparação](/system-design/system-design-concepts/full-text-and-vector-search-indexes).

## Documentation Links

- [Full-text search, SQL Server provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/full-text-search) (doc)
- [What's new in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/whatsnew) (doc)
- [FREETEXTTABLE, Transact-SQL, Microsoft Learn](https://learn.microsoft.com/en-us/sql/relational-databases/system-functions/freetexttable-transact-sql) (doc)
- [CONTAINSTABLE, Transact-SQL, Microsoft Learn](https://learn.microsoft.com/en-us/sql/relational-databases/system-functions/containstable-transact-sql) (doc)
- [Full-text search, Npgsql Entity Framework Core provider](https://www.npgsql.org/efcore/mapping/full-text-search.html) (doc)
- [SQLite FTS5 extension](https://www.sqlite.org/fts5.html) (doc)
