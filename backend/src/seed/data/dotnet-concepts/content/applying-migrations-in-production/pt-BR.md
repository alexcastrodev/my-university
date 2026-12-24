---
version: 1.2
updatedAt: 2026-12-24
title: "Aplicando Migrations em Produção"
summary: "Três cópias da aplicação iniciaram juntas com 3 migrations esperando, e pelo menos uma caiu com erro em todas as 8 tentativas. Como mudar o banco em produção sem parar ninguém."
---
## Objective

O jeito mais fácil de aplicar uma migration é fazer isso quando o programa inicia:

```csharp
await db.Database.MigrateAsync();
```

Com uma cópia do programa, funciona. Em produção costuma haver várias. Iniciei 3 ao mesmo tempo, e repeti 8 vezes:

| Migrations esperando | .NET 10: rodadas com falha | .NET 11 |
|---|---|---|
| 1 | 0 de 8 | 0 de 8 |
| 2 | 6 de 8 | 7 de 8 |
| 3 | **8 de 8** | **8 de 8** |

```text
42701: column "X2" of relation "Products" already exists
```

É como três pessoas entrarem juntas na cozinha, cada uma com a mesma receita, para fazer o mesmo bolo. O EF Core tem uma trava para evitar isso, mas no meu teste, com PostgreSQL, ela só bastou para uma migration. Isso é perigoso: funciona por meses, até o dia em que duas se acumulam. O banco terminou certo. Mas as cópias que falharam não iniciaram.

## Use Cases

- Publicar uma versão nova com várias cópias.
- Renomear ou remover uma coluna sem parar o sistema.
- Criar um índice em uma tabela grande que está em uso.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### Uma pessoa na cozinha

Aplique a migration em um **passo separado**, antes de publicar a versão nova. Há dois jeitos:

**Um programa que só faz isso** (*bundle*):

```bash
dotnet ef migrations bundle -o efbundle

./efbundle --connection "$CONNECTION"
```

Rodar de novo é seguro: ele respondeu `No migrations were applied. The database is already up to date.` No seu pipeline, é mais um passo, com o seu próprio log.

**Um arquivo SQL**, para alguém ler e aprovar:

```bash
dotnet ef migrations script --idempotent -o migrate.sql
```

Com o `--idempotent`, cada passo pergunta antes se já rodou:

```sql
IF NOT EXISTS(SELECT 1 FROM "__EFMigrationsHistory" WHERE "MigrationId" = '...') THEN
    ALTER TABLE "Products" RENAME COLUMN "Total" TO "GrandTotal";
END IF;
```

Mais uma vantagem: a aplicação não precisa de permissão para mudar tabelas. Se alguém a invade, não consegue apagá-las.

### O velho e o novo convivem

Durante a publicação, por alguns minutos, a versão antiga e a nova usam o **mesmo** banco. Se você renomeia uma coluna, a antiga para de funcionar na hora.

A saída é fazer em partes. Para trocar `full_name` por `name`:

| Publicação | No banco | No código |
|---|---|---|
| 1 | Cria `name`, aceitando vazio | Escreve nas duas |
| 2 | Copia os dados antigos para `name` | Lê de `name` |
| 3 | Apaga `full_name` | Só conhece `name` |

É como trocar uma ponte: você constrói a nova ao lado, passa o trânsito, e só então derruba a velha.

Dá mais trabalho. Para uma coluna que ninguém usa ainda, ou um sistema que pode parar por 5 minutos, não é necessário.

### Um índice que para a loja

Criei um índice em uma tabela com 4 milhões de pedidos. Enquanto isso, tentei inserir um pedido:

| Comando | Tempo para criar | Quanto a primeira inserção esperou |
|---|---|---|
| `CREATE INDEX` | 0,9 s | **570 ms** |
| `CREATE INDEX CONCURRENTLY` | 1,4 s | 1 a 3 ms |

O comum fecha a tabela para gravações até terminar. O `CONCURRENTLY` deixa trabalhar, e demora mais. Ele não pode ficar dentro de uma transação, então escreva na mão, em uma migration vazia:

```csharp
protected override void Up(MigrationBuilder migrationBuilder) =>
    migrationBuilder.Sql(
        "CREATE INDEX CONCURRENTLY ix_orders_customer_id ON orders (customer_id);",
        suppressTransaction: true);

protected override void Down(MigrationBuilder migrationBuilder) =>
    migrationBuilder.Sql(
        "DROP INDEX CONCURRENTLY ix_orders_customer_id;",
        suppressTransaction: true);
```

Deixe-o **sozinho** na migration. E se falhar no meio, ele deixa um índice quebrado, que você precisa apagar antes de tentar de novo.

### A lista de conferência

1. Alguém leu o SQL?
2. A versão antiga funciona com o banco novo?
3. Algum comando para uma tabela grande?
4. Há um backup recente, e alguém já testou restaurá-lo?

## Trade-offs

- **O `MigrateAsync` ao iniciar ainda é bom** para um sistema pequeno, com uma cópia, ou para o desenvolvimento.
- **Uma migration que muda muitas linhas demora.** Faça isso fora, em grupos pequenos, e não na publicação.
- **Voltar atrás é difícil.** É mais fácil preparar a mudança para que a versão antiga continue funcionando, e aí você só volta o código.

## Documentation Links

- [Applying migrations, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/applying) (doc)
- [Migrations overview, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/) (doc)
- [EF Core tools reference (.NET CLI), Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/cli/dotnet) (doc)
- [Breaking changes in EF Core 9, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-9.0/breaking-changes) (doc)
- [Indexes, Npgsql EF Core provider](https://www.npgsql.org/efcore/modeling/indexes.html) (doc)
