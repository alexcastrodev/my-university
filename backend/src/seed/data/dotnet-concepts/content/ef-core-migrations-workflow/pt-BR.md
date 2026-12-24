---
version: 1.5
updatedAt: 2026-12-24
title: "Workflow de Migrations do EF Core"
summary: "Tirei a coluna Phone e criei Color. O EF Core entendeu que era um nome novo, e a cor do produto virou 5551234. Como funcionam as migrations, e por que ler cada uma antes de usar."
---
## Objective

O meu produto tinha uma propriedade `Phone`, de que eu não precisava mais. Eu a tirei e, na mesma mudança, criei `Color`. As duas são textos. O EF Core gerou isto:

```csharp
migrationBuilder.RenameColumn(
    name: "Phone",
    table: "Products",
    newName: "Color");
```

Ele achou que eu só tinha trocado o nome. Apliquei, e olhei o produto:

| Name | Color |
|---|---|
| Pen | **5551234** |

Ele não deu **nenhum aviso**. Para ele, `Phone` saiu e entrou outra do mesmo tipo: parece uma troca de nome.

Uma migration é a receita para levar o banco de uma versão à próxima. O EF Core escreve um rascunho, comparando as suas classes com como elas eram. É um bom rascunho. Mas quem assina é você.

## Use Cases

- Criar e mudar tabelas junto com o código.
- Descobrir uma mudança perigosa antes que chegue à produção.
- Trabalhar em equipe sem um apagar a mudança do outro.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com a ferramenta `dotnet-ef` e PostgreSQL 18.

### O ciclo do dia a dia

```bash
dotnet tool install -g dotnet-ef
dotnet add package Microsoft.EntityFrameworkCore.Design

dotnet ef migrations add AddColor
dotnet ef database update
```

1. Mude a classe.
2. `migrations add` escreve a receita, na pasta `Migrations`.
3. **Leia a receita.**
4. `database update` a aplica no seu banco.
5. Faça o commit de tudo junto: classe, receita e o arquivo `Snapshot`.

A tabela `__EFMigrationsHistory` guarda quais já rodaram. Assim, cada uma roda uma vez só.

### Quando ele acerta?

| O que fiz | O que ele gerou | Os dados |
|---|---|---|
| Troquei o nome `Total` → `GrandTotal` | `RenameColumn` | Mantidos |
| Troquei o nome **e o tipo** | Apagar e criar | **Perdidos** |
| Tirei `Phone`, criei `Color` | `RenameColumn` | **Misturados** |
| Troquei o nome da classe e do `DbSet` | Apagar a tabela e criar outra | **Perdidos** |

Nos que perdem dados, ele avisa:

```text
An operation was scaffolded that may result in the loss of data.
Please review the migration for accuracy.
```

No terceiro, ele não diz nada. Só você sabe o significado das colunas.

### Corrigir a receita

Você pode editar o arquivo. É C# comum. Para o caso do `Phone`, mudei para:

```csharp
migrationBuilder.DropColumn(name: "Phone", table: "Products");

migrationBuilder.AddColumn<string>(
    name: "Color", table: "Products", type: "text", nullable: false, defaultValue: "");
```

E para a classe que trocou de nome, use `migrationBuilder.RenameTable(name: "Products", newName: "Items")`.

Para evitar a dúvida: **uma mudança por vez**. Uma migration tira, outra cria.

### Uma coluna nova obrigatória

A tabela já tem linhas. Que valor elas recebem? O EF Core põe um vazio (`defaultValue: ""`). Se isso não faz sentido, faça em três passos, na mesma migration:

```csharp
migrationBuilder.AddColumn<string>(
    name: "Sku", table: "Products", type: "text", nullable: true);

migrationBuilder.Sql("""UPDATE "Products" SET "Sku" = 'OLD-' || "Id";""");

migrationBuilder.AlterColumn<string>(
    name: "Sku", table: "Products", type: "text", nullable: false, oldNullable: true);
```

Não esqueça o `oldNullable: true`. Sem ele, a minha coluna continuou aceitando vazio, e nenhum erro apareceu.

### Esqueci de criar a migration

Acontece muito. Ponha este comando no seu pipeline:

```bash
dotnet ef migrations has-pending-model-changes
```

Ele termina com erro se uma classe mudou e ninguém criou a receita. O `MigrateAsync` também se recusa a rodar nesse caso.

### Duas pessoas ao mesmo tempo

O `Snapshot` é a foto do modelo atual. Se você e um colega criam migrations em branches diferentes, os dois mudam essa foto. No .NET 11 ela guarda o nome da última migration, então o Git mostra um conflito. No .NET 10, o conflito pode não aparecer.

O jeito seguro: tire a sua migration (`dotnet ef migrations remove`), traga as mudanças do colega, e crie a sua de novo.

## Trade-offs

- **Nunca edite uma migration que já rodou em outro lugar.** O banco não vai rodá-la de novo. Crie uma nova.
- **O `Down` desfaz a estrutura, mas não os dados.** Uma coluna apagada volta vazia. Em produção, é melhor corrigir com uma migration nova.
- **Na sua máquina, `database update` é ótimo. Em produção, há mais em que pensar.** Veja [migrations em produção](applying-migrations-in-production).

## Documentation Links

- [Migrations overview, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/) (doc)
- [Customizing migration code, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/managing) (doc)
- [Design-time DbContext Creation, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/cli/dbcontext-creation) (doc)
- [EF Core tools reference (.NET CLI), Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/cli/dotnet) (doc)
- [Data seeding, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/data-seeding) (doc)
