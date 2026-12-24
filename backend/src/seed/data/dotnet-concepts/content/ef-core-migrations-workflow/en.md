---
version: 1.5
updatedAt: 2026-12-24
---
## Objective

My product had a `Phone` property, which I did not need anymore. I took it out and, in the same change, created `Color`. Both are texts. EF Core generated this:

```csharp
migrationBuilder.RenameColumn(
    name: "Phone",
    table: "Products",
    newName: "Color");
```

It thought that I had only changed the name. I applied it, and looked at the product:

| Name | Color |
|---|---|
| Pen | **5551234** |

It did not give **any warning**. For it, `Phone` left and another of the same type entered: it looks like a change of name.

A migration is the recipe to take the database from one version to the next. EF Core writes a draft by comparing your classes with how they were. It is a good draft. But whoever signs it is you.

## Use Cases

- Creating and changing tables together with the code.
- Discovering a dangerous change before it reaches production.
- Working in a team without one erasing the change of the other.

## Deep Dive

I ran everything on .NET 10.0.16 and 11.0.1, with the `dotnet-ef` tool and PostgreSQL 18.

### The everyday cycle

```bash
dotnet tool install -g dotnet-ef
dotnet add package Microsoft.EntityFrameworkCore.Design

dotnet ef migrations add AddColor
dotnet ef database update
```

1. Change the class.
2. `migrations add` writes the recipe, in the `Migrations` folder.
3. **Read the recipe.**
4. `database update` applies it to your database.
5. Commit everything together: class, recipe and the `Snapshot` file.

The table `__EFMigrationsHistory` keeps which ones have already run. So each one runs only once.

### When does it get it right?

| What I did | What it generated | The data |
|---|---|---|
| Changed the name `Total` → `GrandTotal` | `RenameColumn` | Kept |
| Changed the name **and the type** | Delete and create | **Lost** |
| Took out `Phone`, created `Color` | `RenameColumn` | **Mixed up** |
| Changed the name of the class and of the `DbSet` | Delete the table and create another | **Lost** |

In the ones that lose data, it warns:

```text
An operation was scaffolded that may result in the loss of data.
Please review the migration for accuracy.
```

In the third one, it says nothing. Only you know the meaning of the columns.

### Correcting the recipe

You can edit the file. It is common C#. For the case of `Phone`, I changed it to:

```csharp
migrationBuilder.DropColumn(name: "Phone", table: "Products");

migrationBuilder.AddColumn<string>(
    name: "Color", table: "Products", type: "text", nullable: false, defaultValue: "");
```

And for the class that changed its name, use `migrationBuilder.RenameTable(name: "Products", newName: "Items")`.

To avoid the doubt: **one change at a time**. One migration takes out, another one creates.

### A new required column

The table already has lines. Which value do they receive? EF Core puts an empty one (`defaultValue: ""`). If this makes no sense, do it in three steps, in the same migration:

```csharp
migrationBuilder.AddColumn<string>(
    name: "Sku", table: "Products", type: "text", nullable: true);

migrationBuilder.Sql("""UPDATE "Products" SET "Sku" = 'OLD-' || "Id";""");

migrationBuilder.AlterColumn<string>(
    name: "Sku", table: "Products", type: "text", nullable: false, oldNullable: true);
```

Do not forget the `oldNullable: true`. Without it, my column continued to accept an empty value, and no error appeared.

### I forgot to create the migration

It happens a lot. Put this command in your pipeline:

```bash
dotnet ef migrations has-pending-model-changes
```

It ends with an error if a class changed and nobody created the recipe. `MigrateAsync` also refuses to run in this case.

### Two people at the same time

The `Snapshot` is the photo of the current model. If you and a colleague create migrations on different branches, both change this photo. On .NET 11 it keeps the name of the last migration, so Git shows a conflict. On .NET 10, the conflict may not appear.

The safe way: take your migration out (`dotnet ef migrations remove`), bring the changes of your colleague, and create yours again.

## Trade-offs

- **Never edit a migration that has already run in another place.** The database will not run it again. Create a new one.
- **`Down` undoes the structure, but not the data.** An erased column comes back empty. In production, it is better to correct it with a new migration.
- **On your machine, `database update` is great. In production, there is more to think about.** See [migrations in production](applying-migrations-in-production).

## Documentation Links

- [Migrations overview, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/) (doc)
- [Customizing migration code, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/managing) (doc)
- [Design-time DbContext Creation, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/cli/dbcontext-creation) (doc)
- [EF Core tools reference (.NET CLI), Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/cli/dotnet) (doc)
- [Data seeding, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/data-seeding) (doc)
