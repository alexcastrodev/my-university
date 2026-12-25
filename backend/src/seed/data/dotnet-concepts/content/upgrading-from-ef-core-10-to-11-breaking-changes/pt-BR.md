---
version: 1.2
updatedAt: 2026-12-25
title: "Do EF Core 10 para o 11: breaking changes"
summary: "O projeto compilou no EF Core 11 sem erros, e falhou na primeira requisição. As mudanças que o compilador não mostra, como corrigir cada uma, e um roteiro para atualizar sem susto."
---
## Objective

Mudei a versão dos pacotes de 10 para 11. Compilou. Rodei o mesmo código nas duas:

| Código | EF Core 10 | EF Core 11 |
|---|---|---|
| `MigrateAsync()` em um projeto sem migrations | Não faz nada | **Erro** |
| Buscar em uma lista mapeada com `Property()` | Funciona | **Erro** |
| Junção, com uma linha que não tem par | 1 linha | **2 linhas** |

É como mudar para um apartamento novo com os mesmos móveis. Quase tudo encaixa, e a única porta que abre para o outro lado pega você de surpresa.

Esta lição mostra as armadilhas, e em que ordem fazer as coisas.

## Use Cases

- Ir do EF Core 10 para o 11.
- Decidir se é hora de atualizar.
- Um erro que apareceu logo depois da troca.

## Deep Dive

Rodei no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18 e SQLite. Os itens de SQL Server e Cosmos DB vêm da documentação.

### 1. `Migrate` sem migrations

A mensagem na versão 11:

```text
No migrations were found in assembly 'w'. A migration needs to be added before the database can be updated.
```

Antes, o programa abria, e as tabelas não existiam. Agora ele avisa. Escolha:

- Crie a primeira migration, se o projeto deveria ter uma.
- Use `EnsureCreatedAsync()`, se é um teste ou um protótipo.

Há um jeito de desligar o aviso. Não use: ele esconde justamente o problema.

### 2. Listas de valores simples

```csharp
// Funcionava no 10, falha no 11 ao buscar com Contains
modelBuilder.Entity<Product>().Property(p => p.Tags);

// Funciona nos dois
modelBuilder.Entity<Product>().PrimitiveCollection(p => p.Tags);
```

Salvar e ler continuam funcionando. Só a busca falha, com `could not be translated`. Então o erro espera alguém usar aquele filtro. Sem nenhuma configuração, também funciona.

Procure por `.Property(` em campos que são listas.

### 3. Junções que somem

O EF Core 11 tira do SQL as tabelas que a consulta não usa. Fica mais rápido. Mas, se o seu banco tem pedidos sem cliente, a quantidade de linhas pode mudar.

Há [uma lição só sobre isso](join-pruning-and-foreign-keys-without-constraints), com uma consulta que encontra essas linhas. Rode antes de atualizar.

### 4. Listas de objetos em JSON

`OwnsMany(...).ToJson()` ainda funciona, mas está marcado como antigo. A forma nova:

```csharp
modelBuilder.Entity<Customer>().ComplexCollection(c => c.Notes, notes => notes.ToJson());
```

Salvei com a antiga e li com a nova, nos dois bancos, e os dados voltaram iguais. Teste também com uma cópia dos seus.

### 5. SQL Server e Cosmos DB

Da documentação:

- **Um SQL Server antigo.** O EF Core 11 supõe a versão 2022. No 2019, diga isso: `UseSqlServer(connection, o => o.UseCompatibilityLevel(150))`. Sem isso, o `Math.Max` vira uma função que o servidor não tem.
- **Entrada com o Microsoft Entra ID.** É preciso adicionar o pacote `Microsoft.Data.SqlClient.Extensions.Azure`. O compilador não avisa.
- **O Cosmos DB perde campos.** Um campo que está no documento, e não na sua classe, agora é **apagado** ao salvar. Antes, ele ficava. Compare antes as classes com os documentos reais.

### Em que ordem

1. Leia a lista de mudanças na documentação. O link está no fim.
2. Procure linhas órfãs no banco.
3. Troque todos os pacotes do EF Core **e o do banco** para a versão 11, juntos.
4. Compile, e leia também os avisos.
5. Rode os testes com o **mesmo banco da produção**.
6. Abra as páginas principais em um ambiente de teste, com uma cópia dos dados.

Se o pacote do seu banco ainda não tem a versão 11, pare no 3 e espere.

## Trade-offs

- **Você não precisa ter pressa.** O EF Core 10 tem suporte até novembro de 2028.
- **A versão 11 tem menos tempo de suporte.** Quem entra agora vai atualizar de novo mais cedo.
- **Existe um ganho.** Uma consulta foi de 203 ms para 30 ms sem mudar o código. Veja [as novidades](whats-new-in-ef-core-11).

## Documentation Links

- [Breaking changes in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/breaking-changes) (doc)
- [What's new in EF Core 11, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-11.0/whatsnew) (doc)
- [Complex types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/complex-types) (doc)
- [Microsoft.EntityFrameworkCore, NuGet](https://www.nuget.org/packages/Microsoft.EntityFrameworkCore) (doc)
- [SQL Server provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/) (doc)
- [Applying migrations, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/managing-schemas/migrations/applying) (doc)
- [Azure Cosmos DB provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/cosmos/) (doc)
- [Microsoft.Data.SqlClient.Extensions.Azure, NuGet](https://www.nuget.org/packages/Microsoft.Data.SqlClient.Extensions.Azure) (doc)
