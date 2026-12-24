---
version: 1.1
updatedAt: 2026-12-24
title: "Valores Gerados, Defaults e Colunas Computadas"
summary: "Criei uma conta com 0 créditos, e ela nasceu com 10. Como deixar o banco preencher datas e valores padrão, e a armadilha do número zero."
---
## Objective

A regra padrão é: toda conta nova ganha 10 créditos.

```csharp
account.Property(a => a.Credits).HasDefaultValue(10);
```

Uma pessoa vai começar sem créditos, então escrevi:

```csharp
db.Accounts.Add(new Account { FirstName = "Ana", Credits = 0 });
await db.SaveChangesAsync();
```

No banco: **10**.

É como um formulário com um campo vazio. Se você não preenche, o atendente põe o valor padrão. O problema é que, para o EF Core, `0` parece "não preenchido". Ele não tem como saber que você **queria** zero.

## Use Cases

- A data de criação, sem lembrar de preencher.
- Um nome completo montado pelo banco.
- Entender por que um zero ou um `false` "mudou sozinho".

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### Três tipos de valor do banco

```csharp
modelBuilder.Entity<Account>(account =>
{
    account.Property(a => a.Credits).HasDefaultValue(10);
    account.Property(a => a.CreatedAt).HasDefaultValueSql("now()");
    account.Property(a => a.FullName)
        .HasComputedColumnSql("(\"FirstName\" || ' ' || \"LastName\")", stored: true);
});
```

| Tipo | Quando é calculado |
|---|---|
| `HasDefaultValue` | Ao criar, se você não disse nada. Um valor fixo |
| `HasDefaultValueSql` | Ao criar. Uma expressão, como a hora atual |
| `HasComputedColumnSql` | **Sempre**. O banco cuida dela, e você não pode escrever nela |

Depois do `SaveChangesAsync`, os valores já estão no seu objeto. O EF Core os pede na mesma viagem.

### Resolver o zero

Três saídas:

| Jeito | Mandei 0 | Não mandei |
|---|---|---|
| Só `HasDefaultValue(10)` | **10** (errado) | 10 |
| Propriedade `int?` | 0 | 10 |
| Valor padrão na classe | 0 | 10 |

A mais simples é a terceira, e recomendo começar por ela:

```csharp
public int Credits { get; set; } = 10;
```

O valor está à vista, e o EF Core sempre o manda. Sem armadilha.

Use `HasDefaultValue` quando **outros programas** também escrevem na tabela, e precisam do mesmo padrão. Nesse caso, faça a propriedade `int?`. Existe também o `HasSentinel(-1)`, que escolhe outro número para significar "não preenchido".

### O `bool` tem a surpresa contrária

Com `HasDefaultValue(true)`, criei uma conta sem dizer nada sobre `Active`. Ela foi salva como **`false`**, tanto quando eu disse `false` quanto quando não disse nada.

Para o `bool`, o EF Core sempre manda o valor do seu objeto. Então o padrão também vai na classe: `public bool Active { get; set; } = true;`.

### A data da última mudança

O `HasDefaultValueSql("now()")` só roda ao **criar**. Para o "mudado em", há dois jeitos:

- no código, com um [interceptor](ef-core-interceptors-events-and-auditing);
- no banco, com um gatilho (*trigger*), que também vê o que vem de fora do programa.

```csharp
migrationBuilder.Sql("""
    CREATE FUNCTION set_updated_at() RETURNS trigger AS $$
    BEGIN
        NEW."UpdatedAt" = now();
        RETURN NEW;
    END $$ LANGUAGE plpgsql;

    CREATE TRIGGER accounts_updated_at BEFORE UPDATE ON "Accounts"
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    """);
```

```csharp
account.Property(a => a.UpdatedAt).ValueGeneratedOnAddOrUpdate();
```

Essa última linha diz ao EF Core: "o banco cuida disso, leia de volta". No meu teste, a data nova estava no objeto logo depois de salvar. (No SQLite isso não acontece, e no SQL Server uma tabela com gatilho precisa de `UseSqlOutputClause(false)`.)

### Gerado não é o mesmo que mágico

O `ValueGeneratedOnAdd()` **não** cria um valor. Ele só diz: "outra pessoa vai preencher". Se ninguém preenche, a inserção falha, ou um valor vazio é salvo.

## Trade-offs

- **Na classe ou no banco?** Na classe é visível e fácil de testar. No banco vale para todos os que escrevem ali.
- **Uma coluna calculada te prende ao banco.** O `||` acima não funciona no SQL Server.
- **Mudar um padrão não muda as linhas antigas.** Ele é só para as próximas.

## Lab

Neste lab você diz ao EF Core quais valores o banco produz (defaults, relógio, colunas computadas, triggers), para que ele os deixe de fora do `INSERT`, os leia de volta e não confunda "não definido" com um `0` intencional. Você recebe a entidade `Account`, um `ShopDatabase.Create` que já cria o esquema e uma trigger, e um `OnModelCreating` vazio com comentários `TODO`. Com o modelo mudo, todo valor é enviado pela aplicação ou fica vazio. A ideia central é que o EF só deixa o banco decidir quando você declara isso, e que o valor sentinela de cada propriedade precisa ser escolhido com cuidado.

**O cenário**

Uma conta (`Account`) tem `Status`, `Credits`, `CreatedAt`, `UpdatedAt` e `FullName`, e o banco deve preencher todos eles.

- `Entities.cs`: `Account` (com `Credits` inicializado em `-1` no C#, `FullName`, `Initials`) e `Ticket` (com `Ref` do tipo `Guid`).
- `ShopDatabase.cs`: cria o esquema com `EnsureCreated` e uma trigger `Accounts_SetUpdatedAt` que atualiza `UpdatedAt` depois de cada update.
- `ShopDbContext.cs`: onde ficam as configurações.

Os testes rodam em SQLite em memória. O lab deixa de fora sequences, porque o SQLite não as tem, e row versions, que pertencem a outro concept.

**O que você vai fazer, passo a passo**

1. **Default de texto (TODO-00).** Em `Status`, configure o default de banco `"Active"`. No C# ele é nulo até salvar, e o teste espera que o valor volte preenchido, mas que um `Status` definido explicitamente seja respeitado.
2. **Default numérico com sentinela (TODO-01).** `Credits` tem default 10 no banco, mas o inicializador C# é `-1` e um `0` intencional precisa ser gravado como `0`. Escolha qual valor funciona como sentinela para o EF decidir quando omitir a coluna do `INSERT`.
3. **Relógio do banco (TODO-02).** Faça `CreatedAt` ser preenchido por `HasDefaultValueSql("CURRENT_TIMESTAMP")`.
4. **Coluna computada armazenada (TODO-03).** `FullName` é `FirstName || ' ' || LastName` como coluna computada e armazenada. Depois de mudar o sobrenome e salvar, o novo valor deve voltar.
5. **Trigger (TODO-04).** `UpdatedAt` é preenchido pela trigger. Diga ao EF que ele é gerado ao adicionar ou atualizar, e garanta que o novo valor seja lido depois que a trigger rodou (o `RETURNING` do SQLite informa valores antes das triggers).

**Como saber que terminou**

`dotnet test` fica verde. Os testes também inserem uma linha por SQL bruto para provar que os defaults vivem no banco, e não só no EF. Você deve conseguir explicar por que `Credits = 0` precisa ser gravado como zero e por que filtrar por `FullName` vira SQL na coluna computada.

**Desafios opcionais**

- **TODO-05:** um `GuidValueGenerator` do lado do cliente para `Ticket.Ref`, que não é chave e por isso nenhuma convenção o gera.
- **TODO-06:** uma coluna computada virtual (não armazenada) para `Initials`, montada com `upper(substr(FirstName, 1, 1)) || upper(substr(LastName, 1, 1))`. Os testes atuais não cobrem os dois desafios, então confira o resultado você mesmo.

**Pré-requisitos:** EF Core básico (`DbContext`, `SaveChanges`), um pouco de SQL (`DEFAULT`, colunas computadas, triggers) e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. A configuração a escrever está nos comentários `TODO-NN` dentro de `OnModelCreating`, e os testes vermelhos mostram o que o modelo ainda não declara.

## Documentation Links

- [Generated values, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/generated-properties) (doc)
- [What's new in EF Core 8, sentinel values and database defaults, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-8.0/whatsnew#sentinel-values-and-database-defaults) (doc)
- [Sequences, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/sequences) (doc)
- [SQL Server value generation, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/value-generation) (doc)
- [SQLite provider: SaveChanges and the RETURNING clause, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/misc) (doc)
- [SQLite EF Core database provider limitations, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/limitations) (doc)
- [The RETURNING clause, SQLite](https://sqlite.org/lang_returning.html) (doc)
