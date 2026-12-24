---
version: 1.3
updatedAt: 2026-12-24
title: "Colunas JSON e Complex Types"
summary: "Renomeei uma propriedade, e a cidade de todos os clientes antigos ficou vazia, sem erro. Como guardar um endereço ou uma lista dentro de uma coluna, e quando não fazer isso."
---
## Objective

Um cliente tem um endereço e alguns telefones. Você precisa de três tabelas para isso? Não. Dá para guardar tudo junto, na linha do cliente.

Há dois jeitos: abrir em colunas, ou pôr dentro de uma só, em JSON. É a diferença entre uma gaveta com divisórias e uma caixa: na caixa cabe qualquer coisa, mas ninguém confere o que você pôs nela.

Testei o "ninguém confere", com o endereço em JSON. No banco havia `{"Town": "z", "Street": "s"}`, salvo por uma versão antiga, e a classe agora tem `City`:

```text
City = null
```

Nenhum erro. E `City` era uma `string` que "nunca" é vazia.

## Use Cases

- Um endereço, um período, um valor com a moeda.
- Uma lista curta que só faz sentido junto do dono.
- Configurações que variam muito de um cliente para outro.

## Deep Dive

Rodei tudo no .NET 10.0.16 e no 11.0.1, com PostgreSQL 18.

### As classes

```csharp
public class Person
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public Address Address { get; set; } = new();
    public List<Phone> Phones { get; set; } = [];
}

public class Address
{
    public string Street { get; set; } = "";
    public string City { get; set; } = "";
}

public class Phone
{
    public string Number { get; set; } = "";
}
```

`Address` e `Phone` não têm `Id`. Eles não existem sozinhos: são parte da pessoa. O EF Core chama isso de **tipo complexo**.

### Os dois jeitos

```csharp
modelBuilder.Entity<Person>(person =>
{
    person.ComplexProperty(p => p.Address);
    person.ComplexCollection(p => p.Phones, phones => phones.ToJson());
});
```

- `Address`, sem mais nada: vira colunas comuns, `Address_Street` e `Address_City`;
- `Phones`, com `ToJson()`: vira **uma** coluna, com a lista inteira dentro. Para uma lista, tem que ser assim.

Recomendo: colunas para o que é fixo, e JSON para listas e para o que varia.

### Procurar dentro

```csharp
await db.People.Where(p => p.Address.City == "Porto").ToListAsync();
```

O código é o mesmo para os dois jeitos. Medi com 300.000 pessoas, uma vez com o endereço em JSON (`person.ComplexProperty(p => p.Address, a => a.ToJson())`) e outra em colunas:

| | JSON | Coluna |
|---|---|---|
| Sem índice | 16 ms | 13 ms |
| Com índice | 1,3 ms | 1,3 ms |

Então o JSON **não** é lento para procurar, desde que haja um índice. Ele é criado em uma [migration](ef-core-migrations-workflow), para cada campo que você procura:

```sql
CREATE INDEX ix_people_city ON "People" (("Address" ->> 'City'));
```

### Mudar um telefone reescreve todos

Pus 1.000 telefones em uma pessoa, e mudei um. O EF Core mandou a **lista inteira**, 18.000 letras.

Com 5 telefones, não importa. Com uma lista que cresce para sempre, como as mensagens de uma conversa, faça uma tabela.

### Mudar em massa

```csharp
await db.People
    .Where(p => p.Name == "Ana")
    .ExecuteUpdateAsync(set => set.SetProperty(p => p.Address.City, "Porto"));
```

Funciona também dentro do JSON.

### Antes de renomear

Em uma coluna comum, a [migration](ef-core-migrations-workflow) renomeia por você. Dentro do JSON, ela **não mexe em nada**. Você precisa corrigir as linhas antigas:

```sql
UPDATE "People"
SET "Address" = ("Address" - 'Town') || jsonb_build_object('City', "Address" -> 'Town')
WHERE "Address" ? 'Town';
```

O mesmo vale para um campo novo obrigatório: as linhas antigas não o têm, e ele vem como `null`.

## Trade-offs

- **É procurado sozinho, ou outros apontam para ele? Faça uma tabela.** Um produto não pode morar dentro do JSON de um pedido.
- **O banco não confere o lado de dentro do JSON.** Não há tipo, nem limite, nem ligação com outra tabela.
- **Há um jeito mais antigo, `OwnsOne`.** Ele ainda funciona, mas prefira o tipo complexo: a documentação o recomenda desde o EF Core 10.
- **Uma lista de textos ou números não precisa de nada disso**: `List<string>` já funciona sozinha.

## Lab

Neste lab você guarda value objects e listas em colunas JSON com os complex types do EF Core 10, consulta dentro do documento e altera um membro dele, tanto com uma instrução só quanto pelo change tracking. Você recebe a entidade `Customer` e o contexto `ShopDbContext` sem nada mapeado, e as consultas em `CustomerQueries` lançam `NotImplementedException`. A ideia central é ver que, sem o mapeamento, o `Address` não vira nada útil, e que com ele o EF traduz filtros por membros do JSON para SQL e sabe atualizar um pedaço do documento.

**O cenário**

Um cliente tem um endereço obrigatório, um endereço de cobrança opcional, uma lista de endereços de entrega e uma lista de tags.

- `Customer.cs`: `Customer` (`Address`, `Billing?`, `Shipping` como `List<Address>`, `Tags` como `List<string>`) e o `record Address(Street, City, Country)`.
- `ShopDbContext.cs`: `OnModelCreating` com os `TODO` de mapeamento.
- `CustomerQueries.cs`: as consultas e atualizações a implementar.

Os testes rodam em SQLite em memória, semeiam três clientes (Ana, Bruno, Clara) e inspecionam o JSON gravado com `json_extract`. Repare que `Tags` não precisa de configuração: descubra por quê (é uma coleção de primitivos).

**O que você vai fazer, passo a passo**

1. **Mapear os complex types (TODO-00 a TODO-02).** Em `OnModelCreating`, mapeie `Address` como complex property guardada em uma coluna JSON, faça o mesmo com o opcional `Billing` e mapeie `Shipping` como complex collection em uma coluna JSON.
2. **Filtrar dentro do JSON (TODO-03).** Em `NamesByCityAsync`, devolva, em ordem, os nomes dos clientes cujo `Address.City` é a cidade pedida.
3. **Coleção de primitivos (TODO-04).** Em `NamesWithTagAsync`, filtre pelos clientes cuja lista `Tags` contém a tag.
4. **Coleção complexa (TODO-05).** Em `NamesShippingToAsync`, use `Shipping.Any(...)` para achar clientes com ao menos um endereço de entrega no país.
5. **Alterar pelo change tracking (TODO-06).** Em `MoveAsync`, carregue o cliente, substitua o `Address` por uma cópia com a nova cidade (é um record) e chame `SaveChanges`.
6. **Alterar em lote (TODO-07).** Em `AppendToCityAsync`, faça um único `ExecuteUpdate` que acrescenta um sufixo a `Address.City` de todos os clientes do país, sem carregar entidades, e devolva o número de linhas afetadas.

**Como saber que terminou**

`dotnet test` fica verde. Você deve conseguir explicar a diferença entre substituir o valor complexo inteiro (TODO-06) e atualizar um membro dentro do documento (TODO-07), e por que a consulta por cidade não carrega nenhum cliente em memória para filtrar.

**Desafios opcionais**

- **TODO-08:** atualize `Shipping[0].City` em lote sem criar elementos para clientes com lista vazia (sem esse filtro o SQLite cria um elemento pela metade).
- **TODO-09:** leia o texto JSON guardado de um endereço com SQL bruto (`Database.SqlQuery<string>`, com a coluna chamada `Value`).

**Pré-requisitos:** EF Core básico e LINQ, records de C# e o .NET 10 SDK.

**Como rodar:** clone o repositório, entre na pasta do lab e rode `dotnet test`. Os testes usam SQLite em memória. Cada método de consulta lança `NotImplementedException` com um comentário `TODO-NN` e, sem o mapeamento, os testes de leitura e escrita também falham, então a lista de testes vermelhos é o seu checklist.

## Documentation Links

- [Complex types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/complex-types) (doc)
- [What's new in EF Core 10, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-10.0/whatsnew) (doc)
- [What's new in EF Core 8, primitive collections, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/what-is-new/ef-core-8.0/whatsnew#primitive-collections) (doc)
- [ExecuteUpdate and ExecuteDelete, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete) (doc)
- [Owned entity types, EF Core, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/modeling/owned-entities) (doc)
- [JSON data type, SQL Server, Microsoft Learn](https://learn.microsoft.com/en-us/sql/t-sql/data-types/json-data-type) (doc)
- [JSON mapping, Npgsql EF Core provider](https://www.npgsql.org/efcore/mapping/json.html) (doc)
- [SQLite EF Core database provider limitations, Microsoft Learn](https://learn.microsoft.com/en-us/ef/core/providers/sqlite/limitations) (doc)
