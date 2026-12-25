---
version: 1.2
updatedAt: 2026-12-25
title: "Diferenças entre providers do EF Core: PostgreSQL, SQL Server e SQLite"
summary: "Os testes passaram no SQLite, e a produção, no PostgreSQL, falhou. O mesmo código deu respostas diferentes em oito casos. Quais são, e como escolher o banco dos seus testes."
---
## Objective

É comum usar SQLite nos testes, porque é rápido e não precisa instalar nada, e PostgreSQL em produção. O EF Core aceita os dois com o mesmo código. Mas o mesmo código não deu o mesmo resultado:

| O que fiz | SQLite | PostgreSQL |
|---|---|---|
| Salvar `DateTime.Now` | Salvou | **Erro** |
| Salvar 9 letras em um campo com limite de 5 | Salvou | **Erro** |
| Salvar o preço `1.005`, com 2 casas decimais | `1.005` | `1.01` |
| `StartsWith("AL")`, com `Alice` e `alice` | Achou 2 | Achou 0 |
| Ordenar por um `DateTimeOffset` | **Erro** | Funcionou |
| Duas pessoas mudam a mesma linha | A primeira mudança **sumiu** | Erro, como deve ser |
| Texto em coluna de número, por SQL | Aceitou | **Erro** |
| A chave `Guid` que o EF Core cria | Aleatória | Em ordem de tempo |

É como aprender a dirigir em um videogame. As regras parecem as mesmas, até a primeira curva de verdade.

## Use Cases

- Escolher o banco dos testes.
- Trocar o banco de um sistema.
- Entender um erro que só acontece em produção.

## Deep Dive

Rodei no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18 e SQLite. Não rodei no SQL Server. O que digo sobre ele vem da documentação.

### Datas

O PostgreSQL só aceita datas em UTC, ou seja, sem o fuso horário do lugar:

```text
Cannot write DateTime with Kind=Local, only UTC is supported.
```

O SQLite aceita qualquer coisa, e esquece o que era: uma data salva como UTC voltou como `Unspecified`.

A regra que funciona nos dois:

```csharp
order.CreatedAt = DateTime.UtcNow;   // e não DateTime.Now
```

Converta para a hora do usuário só ao mostrar na tela.

### Texto

No PostgreSQL, maiúsculas e minúsculas são diferentes em toda busca. No SQLite, depende do método: o `StartsWith` ignora a diferença, e o `Contains` não. No SQL Server, a instalação comum ignora em tudo.

Se a busca deve ignorar a diferença, diga isso no código. Veja [como buscar texto](ef-core-functions-and-database-specific-translation).

### Limites e números

`HasMaxLength(5)` e `HasPrecision(18, 2)` são só **uma sugestão** para o SQLite. Ele salva o que vier. No PostgreSQL, um texto longo dá erro, e um número é arredondado.

Então confira a entrada antes do banco, na validação da página ou da API.

### Duas pessoas ao mesmo tempo

Li o mesmo produto duas vezes, com estoque 10. Cada um tirou 1, e os dois salvaram. O resultado certo é 8.

- O PostgreSQL recusou o segundo, com `DbUpdateConcurrencyException`.
- O SQLite aceitou os dois, e o estoque ficou em **9**. Uma venda sumiu.

O código era o mesmo, com `IsRowVersion()`. O PostgreSQL tem um número de versão em cada linha, que ele muda sozinho. O SQLite não tem, e não avisa. Veja [transações e concorrência](transactions-and-optimistic-concurrency).

### Mudar uma tabela

PostgreSQL e SQL Server mudam o tipo de uma coluna com um comando. O SQLite não consegue. O EF Core então cria uma tabela nova, copia tudo, e apaga a antiga. Em um arquivo pequeno você não percebe.

### Então, o que usar nos testes?

**O mesmo banco da produção**, em um container que o próprio teste abre. Leva alguns segundos na primeira vez, e pega todas as linhas daquela tabela.

O SQLite continua ótimo para o que ele foi feito: um aplicativo no celular, um programa no computador, um site pequeno. Nesse caso ele também é o seu banco de produção, e os testes com ele estão certos.

## Trade-offs

- **Um container precisa do Docker** em cada máquina, e no pipeline.
- **Testes de regras puras não precisam de banco nenhum.** Deixe o banco para os que salvam e buscam.
- **Um código que funciona em qualquer banco** abre mão do melhor de cada um. Só busque isso se você tem mesmo mais de um em produção.

## Documentation Links

- [Collations and case sensitivity, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/miscellaneous/collations-and-case-sensitivity) (doc)
- [SQLite database provider limitations, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/limitations) (doc)
- [Microsoft SQL Server database provider, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sql-server/) (doc)
- [Collations and case sensitivity, Npgsql Entity Framework Core provider](https://www.npgsql.org/efcore/misc/collations-and-case-sensitivity.html) (doc)
- [Date and time handling, Npgsql documentation](https://www.npgsql.org/doc/types/datetime.html) (doc)
- [Collation support, PostgreSQL documentation](https://www.postgresql.org/docs/current/collation.html) (doc)
