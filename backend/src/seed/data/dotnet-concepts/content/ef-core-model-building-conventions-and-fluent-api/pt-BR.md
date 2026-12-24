---
version: 1.2
updatedAt: 2026-12-24
title: "Construção do Modelo no EF Core: Convenções, Annotations e Fluent API"
summary: "Escrevi que um campo tem limite de 50 letras, e o EF Core o criou com 200, sem avisar. Os três jeitos de descrever as suas tabelas, e qual ganha quando eles discordam."
---
## Objective

Tenho este campo, com um limite de 50 letras:

```csharp
[MaxLength(50)]
public string Nickname { get; set; } = "";
```

E, em outro arquivo, alguém pôs uma regra geral: "todo texto tem 200". O resultado no modelo foi **200**. O meu limite foi ignorado, sem aviso.

O EF Core precisa saber como são as suas tabelas. Você pode dizer de três jeitos, e eles mandam uns nos outros, como em uma empresa: quem está mais acima decide.

## Use Cases

- Entender por que uma coluna saiu com outro tamanho ou nome.
- Organizar a configuração de um sistema com muitas tabelas.
- Deixar uma busca mais rápida com um índice.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### Os três jeitos

| | Exemplo | Força |
|---|---|---|
| **Convenção**: ele adivinha | `Id` vira a chave | Fraca |
| **Atributo**: um bilhete na propriedade | `[MaxLength(50)]` | Média |
| **Fluent API**: código no `DbContext` | `.HasMaxLength(100)` | **Forte** |

Com um atributo de 50 e uma Fluent API de 100 na mesma propriedade, o resultado foi 100.

### O que ele adivinha sozinho

- `Id`, ou `CustomerId` na classe `Customer`, é a chave;
- `string` não pode ser vazio no banco, e `string?` pode;
- `CustomerId` na classe `Order` liga ao `Customer`, e ganha um índice.

Então comece escrevendo só a classe. Configure o que é **diferente**.

### Uma classe de configuração para cada tabela

```csharp
public class CustomerConfiguration : IEntityTypeConfiguration<Customer>
{
    public void Configure(EntityTypeBuilder<Customer> builder)
    {
        builder.ToTable("customers");
        builder.Property(c => c.Name).HasMaxLength(100);
        builder.HasIndex(c => c.Email).IsUnique();
    }
}
```

```csharp
protected override void OnModelCreating(ModelBuilder modelBuilder) =>
    modelBuilder.ApplyConfigurationsFromAssembly(typeof(ShopDb).Assembly);
```

Essa linha acha todas. O `DbContext` fica pequeno, e a sua classe fica livre de bilhetes sobre o banco.

### A regra geral que ignorou o meu limite

```csharp
protected override void ConfigureConventions(ModelConfigurationBuilder builder) =>
    builder.Properties<string>().HaveMaxLength(200);
```

O nome diz "convenções", mas ela tem a força da Fluent API. Por isso ganha dos atributos:

| Propriedade | Sem regra | Com `HaveMaxLength(200)` | Com uma convenção de verdade |
|---|---|---|---|
| Sem nada | sem limite | 200 | 200 |
| `[MaxLength(50)]` | 50 | **200** | 50 |
| Fluent API com 100 | 100 | 100 | 100 |

Se você quer um valor padrão que aceita exceções, faça uma convenção de verdade:

```csharp
public class DefaultTextLength : IModelFinalizingConvention
{
    public void ProcessModelFinalizing(
        IConventionModelBuilder modelBuilder,
        IConventionContext<IConventionModelBuilder> context)
    {
        var texts = modelBuilder.Metadata.GetEntityTypes()
            .SelectMany(entity => entity.GetDeclaredProperties())
            .Where(property => property.ClrType == typeof(string));

        foreach (var text in texts)
            text.Builder.HasMaxLength(200);
    }
}
```

```csharp
builder.Conventions.Add(_ => new DefaultTextLength());
```

Use `Properties<T>()` para o que **não tem** exceção, e esta para o resto.

### O índice vale mais do que todo o resto

Procurei um cliente entre 300.000:

| Coluna | Tempo de cada busca |
|---|---|
| Sem índice | 18,3 ms |
| Com índice | **0,4 ms** |

É a diferença entre ler o livro inteiro e olhar o índice no fim. O `HasIndex` o cria. O EF Core só faz isso sozinho para as colunas que ligam tabelas. Para as que você usa em buscas, **você** precisa pedir.

E o `IsUnique()` garante que não há repetidos, mesmo com duas pessoas se cadastrando juntas.

### Olhe sempre o resultado

O modelo é só um desenho. O que conta é o que vai para o banco. Leia [a migration](ef-core-migrations-workflow) que ele gerou:

- `decimal` sem precisão aceita qualquer tamanho no PostgreSQL. No SQL Server, diga: `.HasPrecision(18, 2)`;
- um texto sem limite vira `text` no PostgreSQL.

## Trade-offs

- **Atributos são mais fáceis de ver**, ao lado da propriedade. Para um projeto pequeno, bastam. Escolha um jeito e use em tudo.
- **Cada índice deixa a gravação um pouco mais lenta**, e ocupa espaço. Crie para as buscas que você faz de verdade.
- **O EF Core monta o modelo uma vez só.** Se a configuração muda para cada cliente, isso não funciona sem um cuidado extra.

## Lab

Neste lab você vê quem vence quando uma convenção, uma data annotation e a Fluent API discordam, e organiza a configuração do modelo com `IEntityTypeConfiguration<T>`, uma convenção de finalização do modelo e `HasData`. Você recebe `Product` e `Category` mapeados só por convenções e atributos, e os pontos de configuração estão vazios, com comentários `TODO`. A ideia central é que o modelo do EF Core é um conjunto de metadados em camadas (convenção, atributo, Fluent API), e os testes inspecionam esses metadados em vez de abrir um banco de servidor.

**O cenário**

Uma loja tem produtos e categorias, e o modelo precisa de nomes de tabela e coluna, tamanhos, índices, conversão de enum e dados iniciais.

- `Entities.cs`: `Product` (com `[MaxLength(50)]` em `Name`, `Sku`, `Price`, um enum `Status`, `CachedLabel`) e `Category` (com `[MaxLength(50)]` em `Slug`).
- `Configurations.cs`: `ProductConfiguration` e `CategoryConfiguration`, ambas `IEntityTypeConfiguration<T>`.
- `ShopDbContext.cs`: `OnModelCreating`, `ConfigureConventions` e a `DefaultStringLengthConvention` (uma `IModelFinalizingConvention`).
- `ShopDbOptions.cs`: as opções do contexto, com SQLite em memória.

Os testes lêem os metadados do modelo (`IModel`) e também criam o banco com `EnsureCreated` para ver o `HasData` e o índice único funcionando.

**O que você vai fazer, passo a passo**

1. **Tabela e tamanho (TODO-00).** Em `ProductConfiguration`, mapeie `Product` para a tabela `products` e permita 120 caracteres em `Name`. Como `Name` também tem `[MaxLength(50)]`, descubra quem vence (a Fluent API).
2. **Sku único (TODO-01).** Limite `Sku` a 20 caracteres e crie um índice único.
3. **Coluna de preço (TODO-02).** Guarde `Price` na coluna `unit_price` com precisão 18 e escala 2.
4. **Fora do modelo (TODO-03).** Ignore `CachedLabel`, um valor só de runtime.
5. **Aplicar as configurações (TODO-04).** Em `OnModelCreating`, aplique todas as `IEntityTypeConfiguration<T>` do assembly.
6. **Convenção de tamanho (TODO-05 e TODO-06).** Em `DefaultStringLengthConvention`, dê 200 caracteres a toda propriedade string pelo construtor de convenção (`property.Builder.HasMaxLength`), para que atributos e Fluent ainda possam sobrescrever. Registre-a em `ConfigureConventions` e armazene `ProductStatus` como texto.
7. **Dados iniciais (TODO-07).** Em `CategoryConfiguration`, use `HasData` para duas categorias: Id 1 "Books" (slug "books") e Id 2 "Games" (slug "games"). `HasData` exige chaves explícitas.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar por que `Category.Slug` continua com 50 caracteres mesmo com a convenção de 200, e por que `Category` continua na tabela `Categories` enquanto `Product` vai para `products`.

**Desafios opcionais**

- **TODO-08:** em `ShopDbOptions`, um `UseSeeding` que adiciona uma terceira categoria em runtime. Compare com `HasData`: só `HasData` entra numa migration.
- **TODO-09:** uma check constraint `CK_products_price` para que `unit_price` não seja negativo.
- **TODO-10:** em `PreConventionShopDbContext`, defina o tamanho padrão com `Properties<string>().HaveMaxLength` e veja o que acontece com o `[MaxLength(50)]` de `Category.Slug`.

**Pré-requisitos:** noções de EF Core (`DbContext`, `DbSet`, a ideia de migrations), atributos como `[MaxLength]` e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Os testes usam SQLite em memória, sem servidor. Os pontos a preencher são comentários `TODO-NN` dentro de `Configurations.cs`, `ShopDbContext.cs` e `ShopDbOptions.cs`, e cada teste vermelho aponta o que ainda falta.

## Documentation Links

- [Creating and configuring a model, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/) (doc)
- [Model bulk configuration, ConfigureConventions and custom conventions, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/bulk-configuration) (doc)
- [Entity properties, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/entity-properties) (doc)
- [Data seeding, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/data-seeding) (doc)
- [Compiled models, advanced performance topics, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/performance/advanced-performance-topics#compiled-models) (doc)
- [EF Core tools reference, dotnet ef, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/cli/dotnet) (doc)
- [SQLite EF Core database provider limitations, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/limitations) (doc)
