---
version: 1.1
updatedAt: 2026-12-24
title: "Logging, Query Tags e Diagnóstico no EF Core"
summary: "O banco está lento, e há uma consulta presa lá. De qual tela ela veio? Como ver o SQL que o EF Core manda, e como pôr um nome em cada consulta."
---
## Objective

O banco está lento. Você olha as consultas em execução, e acha isto:

```sql
SELECT p."Id", p."Name", p."Price" FROM "Products" AS p WHERE p."Price" > 1
```

Qual das suas 80 telas fez isso? Você não sabe. Agora com mais uma linha no código:

```csharp
var products = await db.Products
    .TagWith("Price list screen")
    .Where(p => p.Price > 1)
    .ToListAsync();
```

```sql
-- Price list screen

SELECT p."Id", p."Name", p."Price" FROM "Products" AS p WHERE p."Price" > 1
```

O nome vai junto até o banco. É como escrever o seu nome na marmita na geladeira da empresa: quem abre sabe de quem é.

O EF Core escreve o SQL por você. Esta lição mostra como ler o que ele escreveu.

## Use Cases

- Uma tela lenta, e você quer saber por quê.
- Descobrir se uma página faz 2 consultas ou 200.
- Achar no código uma consulta que você viu no banco.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### Uma consulta: `ToQueryString`

```csharp
Console.WriteLine(db.Products.Where(p => p.Price > 1).ToQueryString());
```

Ele mostra o SQL sem rodar. É o jeito mais rápido quando você já sabe qual consulta quer ver.

### Todas: o log

Enquanto desenvolve:

```csharp
options.UseNpgsql(connectionString)
    .LogTo(Console.WriteLine, [RelationalEventId.CommandExecuted]);
```

```text
Executed DbCommand (2ms) [Parameters=[@p0='?', @p1='?'], CommandType='Text', ...]
INSERT INTO "Products" ("Name", "Price") VALUES (@p0, @p1)
```

Você vê o tempo e o SQL. Abra uma página e **conte**. Se o número cresce com o número de linhas, é [N+1](loading-related-data-and-n-plus-one).

Em uma aplicação ASP.NET Core, o log já existe, e você o controla no `appsettings.json`:

```json
{
  "Logging": {
    "LogLevel": {
      "Default": "Information",
      "Microsoft.EntityFrameworkCore.Database.Command": "Warning"
    }
  }
}
```

Com `Warning`, só aparecem os erros. Troque para `Information` quando estiver investigando.

### Por que há um `?` no lugar dos valores

Eles podem ser dados privados. Há uma chave para mostrá-los, `EnableSensitiveDataLogging()`, e veja o que achei no log depois de ligá-la:

```text
Parameters=[@p0='secret-password' (Nullable = false), @p1='0']
```

Então ligue só na sua máquina:

```csharp
if (builder.Environment.IsDevelopment())
    options.EnableSensitiveDataLogging();
```

### Um erro que não diz qual propriedade

O banco tem um valor vazio onde a sua classe não aceita:

| | Mensagem |
|---|---|
| Normal | `Column 'Name' is null.` |
| Com `EnableDetailedErrors()` | `...reading a database value for property 'Product.Name'. The expected type was 'System.String'...` |

A segunda diz a classe e a propriedade. Ligue quando estiver procurando esse tipo de erro.

### Um teste que conta as consultas

Para garantir que uma página não piore sem ninguém perceber:

```csharp
public class CommandCounter : DbCommandInterceptor
{
    public int Count { get; private set; }

    public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
        DbCommand command, CommandEventData data, InterceptionResult<DbDataReader> result,
        CancellationToken ct = default)
    {
        Count++;
        return ValueTask.FromResult(result);
    }
}
```

No teste, acrescente-o com `AddInterceptors(counter)`, chame a página, e confira o `counter.Count`. É a melhor defesa contra o N+1.

### Em produção

Não ligue tudo. Escolha:

- as [consultas lentas](ef-core-interceptors-events-and-auditing), com um interceptor de poucas linhas;
- as ferramentas do banco, como o `pg_stat_statements`, que somam o tempo de cada consulta;
- o [OpenTelemetry](opentelemetry-logs-metrics-and-traces), para ver a consulta dentro da requisição inteira.

## Trade-offs

- **A tag é um texto fixo.** Não ponha o número do usuário nela: cada texto diferente é outra consulta para o banco.
- **O `TagWithCallSite()` escreve o arquivo e a linha** sozinho. É prático, mas mostra o caminho da sua máquina.
- **Log demais esconde o que importa.** E custa dinheiro para guardar.

## Lab

Neste lab você responde à pergunta "o que o EF Core realmente mandou para o banco?" com `ToQueryString`, categorias e event ids do `ILogger`, query tags e um interceptor, e vê o que `EnableSensitiveDataLogging` e `EnableDetailedErrors` mudam. Você recebe um catálogo minúsculo (`Product`) em SQLite em memória, sem Docker nem servidor, e vários pontos com `TODO` no código. A ideia central é que o diagnóstico do EF Core está em camadas (log, tags, interceptors) e que cada uma mostra uma coisa diferente: o texto do SQL, os parâmetros e quantos comandos foram emitidos.

**O cenário**

Os testes capturam o que o EF Core registra com um `ILoggerProvider` de teste que você termina primeiro, e depois conferem o texto do SQL, os parâmetros no log e o número de comandos.

- `LogCapture.cs`: `ListLoggerProvider`, que guarda `LogEntry` (categoria, nível, event id, mensagem). O `Log` está vazio.
- `CatalogQueries.cs`: `ExpensiveSql` e `Expensive` a implementar, e `LoadOneByOne` já pronto (o clássico N+1: um comando para os ids e um por linha).
- `DbFactory.cs`: `Create`, que monta o `DbContext` com SQLite e recebe o logger factory, as duas flags de diagnóstico e os interceptors.
- `CommandCounter.cs`: um `DbCommandInterceptor` que deve contar os comandos.
- `Catalog.cs` (pronto): `Product`, o contexto e a semente.

**O que você vai fazer, passo a passo**

1. **Gravar os logs (TODO-00).** Em `ListLogger.Log`, adicione ao dono um `LogEntry` com a categoria, o nível, o event id e a mensagem formatada (`formatter(state, exception)`).
2. **SQL sem executar (TODO-01).** Em `ExpensiveSql`, devolva o SQL (com o cabeçalho dos parâmetros) de "produtos com preço acima de `min`, ordenados por nome" sem executar. A variável `min` deve ser capturada para virar o parâmetro `@min`.
3. **Tags (TODO-02).** Em `Expensive`, devolva a mesma consulta como `IQueryable`, marcada duas vezes com `TagWith` ("Catalog: expensive products" e "Called from the price list screen"). As tags viram comentários acima do SQL.
4. **Logger e flags (TODO-03).** Em `DbFactory.Create`, mande os logs do EF para o `loggerFactory` e ligue ou desligue os dados sensíveis e os erros detalhados segundo as duas flags. Leia a mensagem `Executed DbCommand` com as flags desligadas e ligadas (`@min='?'` contra `@min='20'`).
5. **Interceptors (TODO-04).** Ainda em `Create`, registre os interceptors recebidos.
6. **Contar comandos (TODO-05 e TODO-06).** Em `CommandCounter`, conte o comando e guarde o texto em `ReaderExecuting` e faça o mesmo em `ReaderExecutingAsync`, que é um gancho separado.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar por que o `ToQueryString` não aparece no log de execução, por que os valores dos parâmetros ficam escondidos por padrão, o que `EnableDetailedErrors` muda numa propriedade nula e como o contador revela o N+1 (1 mais o número de linhas).

**Desafios opcionais**

- **TODO-07:** adicione `ExpensiveWithCallSite`, que também chama `TagWithCallSite()`. O que o comentário contém?
- **TODO-08:** adicione `DbFactory.CreateWithLogTo(connection, Action<string> sink)`, que registra só `RelationalEventId.CommandExecuted` em `Information` por `LogTo`. Os testes atuais não cobrem esses dois itens.

**Pré-requisitos:** consultas básicas do EF Core, `Microsoft.Extensions.Logging` e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Os métodos principais lançam `NotImplementedException` e os demais pontos (`Log`, `Create`, `CommandCounter`) estão vazios com comentários `TODO-NN`, então os testes vermelhos mostram o que falta.

## Documentation Links

- [Simple logging, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/logging-events-diagnostics/simple-logging) (doc)
- [Using Microsoft.Extensions.Logging in EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/logging-events-diagnostics/extensions-logging) (doc)
- [Query tags, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/querying/tags) (doc)
- [Interceptors, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/logging-events-diagnostics/interceptors) (doc)
- [EntityFrameworkQueryableExtensions.ToQueryString, Microsoft Learn](https://learn.microsoft.com/en-us/dotnet/api/microsoft.entityframeworkcore.entityframeworkqueryableextensions.toquerystring) (doc)
