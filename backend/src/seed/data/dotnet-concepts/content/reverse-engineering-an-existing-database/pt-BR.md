---
version: 1.1
updatedAt: 2026-12-25
title: "Engenharia Reversa de um Banco Existente"
summary: "O banco já existe, e um comando escreve as classes para você. Ele também escreveu a senha no código, deixou uma coluna de fora e, na segunda vez, apagou as minhas mudanças. Como usar bem."
---
## Objective

Você chegou a uma empresa com um banco de dez anos. Ninguém quer escrever à mão as classes de todas as tabelas. Um comando faz isso: lê o banco e escreve o C#. Chama-se *scaffold*.

É como uma planta da casa desenhada por quem só olhou as paredes. Os cômodos estão certos. Mas por que cada um existe, só quem mora lá sabe.

Rodei em um banco antigo pequeno. Ele acertou bastante, e houve quatro coisas que você precisa conferir. Elas estão nesta lição.

## Use Cases

- Começar um sistema em .NET sobre um banco antigo.
- Ler um banco que outro time muda.
- Conferir se o seu modelo bate com o banco real.

## Deep Dive

Rodei no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18. As duas versões escreveram o mesmo código.

### O comando

O projeto precisa dos pacotes do banco e do `Microsoft.EntityFrameworkCore.Design`:

```bash
dotnet ef dbcontext scaffold "$CONNECTION" Npgsql.EntityFrameworkCore.PostgreSQL \
  --context LegacyDb --output-dir Models --no-onconfiguring
```

A última opção importa. Sem ela, o endereço do banco, **com a senha**, é escrito dentro de `LegacyDb.cs`. Há um aviso, mas o arquivo fica pronto para ir ao Git.

### O que ele acerta

| No banco | Em C# |
|---|---|
| Tabela `order_hdr` | Classe `OrderHdr` |
| Coluna `cust_id` | `CustId`, com o nome original guardado |
| Tabela que só junta pedidos e etiquetas | Lista `Tags` no pedido, sem uma classe |
| Coluna calculada | Calculada, com a fórmula |
| View | Classe sem chave, só para leitura |

### O que você precisa conferir

**1. Relacionamentos que não estão no banco.** Uma tabela tinha `cust_id`, mas sem chave estrangeira. Para o comando, é só um número. Você adiciona o relacionamento.

**2. Tipos que ele não conhece.** Uma coluna com um `enum` do PostgreSQL ficou **de fora** da classe. Só houve esta linha na tela:

```text
Enum column 'public.feel.m' cannot be scaffolded, define a CLR enum type and add the property manually.
```

Leia tudo o que o comando escreve.

**3. Regras.** O banco só aceitava `ch > 0`. A classe não diz nada sobre isso. A regra continua valendo, mas você descobre ao salvar, com um erro.

**4. Datas sem fuso horário.** Uma coluna `timestamp` virou um `DateTime` comum. Quando salvei `DateTime.UtcNow` nela, falhou. Para o motivo, veja [datas no EF Core](ef-core-provider-differences-postgresql-sql-server-sqlite).

### Onde escrever o seu código

Quando o banco muda, você roda de novo com `--force`. Eu tinha adicionado uma linha em `Customer.cs`. Ela **sumiu**. O comando escreve o arquivo inteiro outra vez.

Então nunca mexa nos arquivos gerados. As classes são `partial`, ou seja, podem continuar em outro arquivo:

```csharp
public partial class Customer
{
    public string Label => $"{CustName} ({Status})";
}

public partial class LegacyDb
{
    partial void OnModelCreatingPartial(ModelBuilder modelBuilder)
        => modelBuilder.Entity<Loose>()
            .HasOne<Customer>().WithMany().HasForeignKey(l => l.CustId);
}
```

Rodei o comando de novo, e esse arquivo ficou inteiro. O `OnModelCreatingPartial` é chamado no fim, e é o lugar dos relacionamentos que faltam.

O `enum` que faltava também entra assim:

```csharp
public enum Mood { Ok, Bad }

public partial class Feel
{
    public Mood? M { get; set; }
}
```

E na configuração, `UseNpgsql(connection, o => o.MapEnum<Mood>("mood"))`. O nome da coluna também precisa ser dito, com `HasColumnName("m")`.

### Quem manda no banco?

Decida isso no começo:

- **O banco manda.** Outro time o muda, e você roda o comando de novo. Não crie migrations.
- **O código manda.** Rode o comando **uma vez**, e daí em diante use [migrations](ef-core-migrations-workflow). Os arquivos passam a ser seus, e você pode mudá-los.

Misturar os dois dá dois donos à mesma tabela.

## Trade-offs

- **Os nomes antigos vêm junto.** `OrderHdr` não é um bom nome. Se o código manda, renomeie a classe e mantenha `ToTable("order_hdr")`.
- **Você não precisa de todas as tabelas.** `--table customer --table order_hdr` traz só essas.
- **Para só duas ou três consultas**, [SQL à mão](raw-sql-unmapped-types-and-views) pode ser mais simples que o modelo inteiro.

## Lab

Neste lab você roda o scaffolder do EF Core 10 (o motor por trás de `dotnet ef dbcontext scaffold`) contra um pequeno banco SQLite legado e lê o que ele produz: nomes, chaves, defaults, uma tabela de junção, uma view, uma tabela sem chave primária e uma coluna cujo tipo o scaffolder teve que adivinhar. Depois você altera o resultado com segurança, usando uma classe `partial` escrita à mão que sobrevive a um novo scaffold. Você recebe o banco legado e o scaffolder já montados (`LegacySchema` e `CreateScaffolder`), e o resto são stubs que lançam `NotImplementedException`. A ideia central é que o código gerado nunca se edita: o que é seu mora em outro arquivo.

**O cenário**

O banco legado usa nomes em maiúsculas com sublinhado de propósito.

- `LegacySchema.cs` (pronto): cria `CUSTOMER`, `ORDER_HDR`, `ORDER_LINE` (chave composta), `TAG`, `ORDER_TAG` (tabela de junção simples), `AUDIT_LOG` (sem chave primária) e a view `V_ORDER_TOTALS` (a coluna do `SUM` não tem tipo declarado).
- `Scaffolding.cs`: `ScaffoldSettings` (os flags da CLI como um record), `ScaffoldModel` e `ScaffoldToDirectory` para implementar. `Scaffold` já devolve nome de arquivo e código-fonte em memória.
- `Presets.cs`, `Findings.cs` e `PartialExtension.cs`: presets de flags, leitura do texto gerado e o arquivo escrito à mão.

O scaffolder roda dentro do processo de teste, sem `dotnet-ef`, servidor ou rede. Os testes conferem trechos do código gerado e o compilam com Roslyn para provar que o seu código à mão se encaixa.

**O que você vai fazer, passo a passo**

1. **Traduzir flags em chamada (TODO-00).** Em `ScaffoldModel`, chame `IReverseEngineerScaffolder.ScaffoldModel` com tabelas, `UseDatabaseNames`, `NoPluralize`, `UseDataAnnotations`, nome do contexto e namespaces, suprimindo o `OnConfiguring` e o aviso da connection string (o equivalente a `--no-onconfiguring`).
2. **Nomes do banco (TODO-01).** Em `Presets.DatabaseNames`, mantenha os nomes como o banco os tem (`--use-database-names --no-pluralize`), então `CUSTOMER` continua `CUSTOMER`.
3. **Data annotations (TODO-02).** Em `Presets.DataAnnotations`, use atributos (`[Table]`, `[Column]`, `[Key]`, `[Keyless]`) em vez de chamadas Fluent. Repare no que continua no `OnModelCreating` mesmo assim (`OnDelete`, `ValueGeneratedNever`, a tabela de junção).
4. **Só algumas tabelas (TODO-03).** Em `Presets.OnlyTables`, escaneie só as tabelas ou views nomeadas (`--table`).
5. **Ler o que o scaffolder decidiu (TODO-04).** Em `Findings.KeylessEntities`, ache as entidades sem chave pelo `HasNoKey()`. Em `ByteArrayProperties`, ache as propriedades tipadas como `byte[]` porque a coluna da view não tinha tipo.
6. **Estender sem editar (TODO-05).** Em `PartialExtension.Source`, escreva um segundo arquivo com `partial class LegacyDb` (`OnModelCreatingPartial`, com cascade em `OrderLine`) e `partial class Customer` (uma propriedade `Display`). Ele precisa compilar com o código gerado e sobreviver a um novo scaffold.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar por que a tabela de junção virou skip navigations em vez de uma classe, por que o `AuditLog` e a view são keyless e por que o seu arquivo parcial continua valendo depois de adicionar uma coluna e escanear de novo.

**Desafios opcionais**

- **TODO-06:** `ScaffoldToDirectory` escreve os arquivos em disco. Sem `force` o scaffolder deve se recusar a sobrescrever (o equivalente a `--output-dir Models` e `--force`).
- **TODO-07:** `PartialExtension.SourceWithGeneratedKeys` corrige o `ValueGeneratedNever()` que o scaffolder adivinhou para colunas `INTEGER PRIMARY KEY`, mantendo o cascade.

**Pré-requisitos:** C# e EF Core básicos (DbContext, Fluent API, data annotations), SQL básico (chaves primárias e estrangeiras, views) e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Cada stub lança `NotImplementedException("TODO-NN")`, então os testes vermelhos indicam o TODO que falta.

## Documentation Links

- [Reverse engineering, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/scaffolding/) (doc)
- [Custom reverse engineering templates, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/scaffolding/templates) (doc)
- [EF Core tools reference, .NET CLI, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/cli/dotnet) (doc)
- [Connection strings, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/miscellaneous/connection-strings) (doc)
- [Keyless entity types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/keyless-entity-types) (doc)
